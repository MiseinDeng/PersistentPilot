import assert from 'node:assert/strict'
import { revision, SourceError, withVerifiedUpstream } from './upstream.mjs'

const use = 'node research/qwen/compare.mjs --source PATH'
const identity = { ownerId: 'driver-a', sessionId: 'parked-trip' }
const clock = Date.UTC(2026, 0, 15, 9)

async function compare(get) {
  const { AgentHistory } = await get('examples/smart-cockpit/agent/agent-history.mjs')
  const { SessionConversationHistory } = await get('server/src/app/session-conversation-history.mjs')
  const { ConversationSync } = await get('server/src/conversation/conversation-sync.mjs')
  const { buildRecentConversationContext } = await get('server/src/conversation/frontend-agent-context.mjs')
  const { SessionDigestPool } = await get('server/src/conversation/session-digest.mjs')
  const { SessionSummariser } = await get('server/src/conversation/session-summariser.mjs')
  const { recordTaskResult } = await get('server/src/conversation/task-result-projector.mjs')
  const { createSessionHeader, normalizeSessionEvent } = await get('shared/session-events.mjs')

  function record(sync, id, content, options = {}) {
    sync.record({ ...identity, id, content, role: 'user', source: 'voice-user', ...options })
  }

  function complete(sync, id, result) {
    recordTaskResult({ ...identity, conversationSync: sync, task: { id, status: 'completed', result } })
  }

  function present(sync, taskId, content) {
    record(sync, `shown-${taskId}`, content, { role: 'assistant', source: 'agent-presentation', taskId })
  }

  function restart(populate) {
    const createdAt = new Date(clock).toISOString()
    const records = [createSessionHeader({ ...identity, createdAt })]
    const journal = {
      append({ event }) {
        records.push(normalizeSessionEvent(event, {
          sessionId: identity.sessionId,
          seq: records.length,
          time: new Date(clock + 1_000 * records.length).toISOString(),
        }))
      },
      readAllSync() {
        return [{ records: JSON.parse(JSON.stringify(records)) }]
      },
    }

    const live = new ConversationSync()
    const writer = new SessionConversationHistory({ conversationSync: live, sessionJournal: journal })
    writer.start()
    populate(live)
    writer.close()

    const restored = new ConversationSync()
    const reader = new SessionConversationHistory({ conversationSync: restored, sessionJournal: journal })
    reader.start()
    reader.close()
    assert.equal(restored.frontendContext({ ...identity, ownerId: 'driver-b' }).length, 0,
      '换驾驶员后不应恢复本档案的消息。')
    assert.equal(restored.frontendContext({ ...identity, sessionId: 'another-trip' }).length, 0,
      '换会话后不应直接恢复本会话的消息。')
    const visible = restored.frontendContext(identity)
    return { visible, restored, text: buildRecentConversationContext(visible) }
  }

  const answer = '白桥书店周一休息。'
  const alternativeWording = '周一去会扑空。'
  function resultAndPresentation(presentation) {
    return restart(sync => {
      record(sync, 'request', '白桥书店周一开门吗？')
      complete(sync, 'hours', answer)
      if (presentation) present(sync, 'hours', presentation)
    })
  }

  const internalOnly = resultAndPresentation(null)
  const sameWords = resultAndPresentation(answer)
  const differentWords = resultAndPresentation(alternativeWording)
  assert.equal(internalOnly.visible.at(-1)?.source, 'agent-result', '缺少呈现时，前台恢复仍可带入内部结果。')
  assert.equal(sameWords.visible.at(-1)?.source, 'agent-presentation', '有呈现时，前台恢复应使用呈现记录。')
  assert.ok(internalOnly.text.includes(answer) && internalOnly.text === sameWords.text,
    '内部结果与同字呈现在近期文字中应一致。')
  assert.ok(!JSON.stringify(internalOnly.restored.coordinatorSnapshot(identity)).includes(answer) &&
    JSON.stringify(sameWords.restored.coordinatorSnapshot(identity)).includes(answer),
    '协调侧应能区分内部结果与对外呈现。')
  assert.ok(differentWords.text.includes(alternativeWording) && !differentWords.text.includes(answer),
    '前台恢复应保留实际呈现的措辞。')

  function presentationOrder(order) {
    const backend = new AgentHistory()
    const tasks = {
      east: ['问东岸展厅开放时间。', '东岸展厅下午开放。'],
      west: ['问西岸展厅有无寄存柜。', '西岸展厅有寄存柜。'],
    }
    const frontend = restart(sync => {
      for (const [id, [request]] of Object.entries(tasks)) record(sync, `ask-${id}`, request)
      for (const id of ['west', 'east']) {
        const [request, result] = tasks[id]
        backend.append('context-a', request, result)
        complete(sync, id, result)
      }
      for (const id of order) present(sync, id, tasks[id][1])
    })
    assert.equal(backend.messages('context-b').length, 0, '另一任务上下文应为空。')
    return { backend: backend.messages('context-a'), frontend }
  }

  const eastFirst = presentationOrder(['east', 'west'])
  const westFirst = presentationOrder(['west', 'east'])
  assert.deepEqual(eastFirst.backend, westFirst.backend, '呈现顺序不应改变后台完成历史。')
  assert.equal(eastFirst.frontend.visible.at(-1)?.taskId, 'west', '前台最后呈现应为西岸。')
  assert.equal(westFirst.frontend.visible.at(-1)?.taskId, 'east', '前台最后呈现应为东岸。')
  assert.ok(eastFirst.frontend.text !== westFirst.frontend.text, '前台近期文字应随呈现顺序改变。')

  const history = new AgentHistory()
  for (let n = 1; n <= 51; n++) history.append('context-a', `请求 ${n}`, `回复 ${n}`)
  const previous = history.messages('context-a')
  assert.equal(previous.length, 98, '后台应能取回 49 组过去的请求和答复。')
  assert.equal(previous[0]?.content, '请求 3', '后台应从第 3 组开始。')
  assert.equal(new AgentHistory().messages('context-a').length, 0, '新建后台历史应为空。')
  const { visible } = restart(sync => {
    for (let n = 1; n <= 45; n++) record(sync, `turn-${n}`, `问题 ${n}`)
  })
  assert.equal(visible.length, 40, '前台近期投影应恢复 40 条消息。')
  assert.equal(visible[0]?.content, '问题 6', '前台近期投影应从第 6 条开始。')

  async function summaryTrial(count, location, offset, includePlace) {
    const sync = new ConversationSync()
    const remark = '这扇窗起雾了，像盖了一层薄纱。'
    record(sync, 'remark', includePlace ? `${remark}车停在${location}。` : remark, { createdAt: clock + offset })
    record(sync, 'reply', '雨点正在玻璃外面打拍子。', { role: 'assistant', source: 'realtime-direct' })
    const followups = ['等雨小些再走。', '现在还早。', '风把树叶吹过来了。']
    for (const [i, content] of followups.slice(0, count - 1).entries()) {
      record(sync, `follow-${i}`, content)
    }

    const received = []
    let now = clock
    const pool = new SessionDigestPool({ now: () => now })
    const summariser = new SessionSummariser({
      digestPool: pool,
      conversationSync: sync,
      logger: {},
      async llmCall({ user }) {
        received.push(user)
        return JSON.stringify({ topics: ['薄纱'], gist: '乘员用薄纱比喻车窗上的雾气。' })
      },
    })
    await summariser.maybeRun(identity)
    now += 5 * 86_400_000
    return { received, matches: pool.search({ ownerId: identity.ownerId, keyword: '薄纱' }).length }
  }

  const one = await summaryTrial(1, '雁石广场', 0, false)
  const three = await summaryTrial(3, '雁石广场', 0, false)
  const four = await summaryTrial(4, '雁石广场', 0, false)
  const otherTime = await summaryTrial(4, '铜环花园', 1_000, false)
  const marked = await summaryTrial(4, '雁石广场', 0, true)
  const otherMarked = await summaryTrial(4, '铜环花园', 1_000, true)

  assert.deepEqual([one.received.length, three.received.length, four.received.length], [0, 0, 1],
    '有 1、3、4 条用户消息时，摘要回调次数应分别为 0、0、1。')
  assert.deepEqual([one.matches, three.matches, four.matches, otherTime.matches], [0, 0, 1, 1],
    '五天后，达到条件并写入的固定摘要应仍可按话题找到。')
  assert.ok(four.received[0] === otherTime.received[0], '仅改变发言时间时，摘要回调的文字应一致。')
  assert.ok(marked.received[0]?.includes('雁石广场') && otherMarked.received[0]?.includes('铜环花园') &&
    marked.received[0] !== otherMarked.received[0], '显式把地点写入发言时，摘要回调应收到对应区别。')
}

const args = process.argv.slice(2)
if (args.length === 0 || (args.length === 1 && args[0] === '--help')) {
  console.log(use)
} else if (args.length !== 2 || args[0] !== '--source' || !args[1] || args[1].startsWith('--')) {
  console.error(use)
  process.exitCode = 2
} else {
  try {
    const checked = await withVerifiedUpstream(args[1], compare)
    console.log(`Qwen Audio Agent v2.3.0 ${revision.slice(0, 7)}，${checked} 个上游文件通过 SHA-256 校验。`)
    console.log('通过 · 同字的内部结果与呈现近期文字相同，后台完成和前台呈现顺序可分开。')
    console.log('通过 · 前台恢复 40 条消息，原后台可取 49 轮，新建后台为空。')
    console.log('通过 · 1、3、4 条用户消息触发摘要回调 0、0、1 次，只有文本中写明的地点进入回调。')
  } catch (error) {
    const message = error instanceof SourceError || error instanceof assert.AssertionError
      ? error.message
      : '无法运行已校验的组件。此对照已在 Node.js 24 上验证。'
    console.error(message)
    process.exitCode = 1
  }
}
