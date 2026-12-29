'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {test} = require('node:test');
const {Pilot} = require('../duo/pilot.cjs');

function fakeModel(turn = () => '收到。') {
  const requests = [];
  const released = [];
  let active = 0;
  let peak = 0;
  return {
    requests,
    released,
    get peak() { return peak; },
    async generate(request) {
      const thread = request.thread || `thread-${requests.length + 1}`;
      const input = {...request, context: JSON.parse(request.prompt), issuedThread: thread};
      requests.push(input);
      peak = Math.max(peak, ++active);
      try {
        return {thread, text: await turn(input), usage: {input: 120, output: 8}};
      } finally {
        active--;
      }
    },
    async release(thread) { released.push(thread); },
    async close() {}
  };
}

function start(t, model, options = {}) {
  const pilot = new Pilot({...options, model, config: {idleMs: 0, ...options.config}});
  t.after(() => pilot.close());
  return pilot;
}

function ok(result) {
  assert.equal(result.ok, true, result.message);
  return result;
}

function contains(view, text) {
  assert.ok(JSON.stringify(view).includes(text), `Missing ${text} from model-visible data`);
}

function omits(view, text) {
  assert.ok(!JSON.stringify(view).includes(text), `Unexpected ${text} in model-visible data`);
}

test('driver input aborts a running side turn and retains a single FIFO model lane', async t => {
  const entered = Promise.withResolvers();
  const finish = Promise.withResolvers();
  let side;
  let lateResult;
  const model = fakeModel(async input => {
    if (input.role === 'main') return '收到。';
    side = input;
    const result = input.invoke('revise_note', {key: '候选', text: '撤销这份草稿', sources: [1]});
    entered.resolve(result);
    await finish.promise;
    lateResult = input.invoke('revise_note', {key: '迟到工具结果', text: '不可发布'});
    return '被打断后仍返回的草稿';
  });
  const pilot = start(t, model);
  await pilot.say('整理开始前的一句话');
  const initialBook = pilot.state().book;
  const rest = pilot.rest();
  try {
    ok(await entered.promise);
    assert.deepEqual(pilot.state().book, initialBook);
    const first = pilot.say('先听这一句');
    const second = pilot.say('再听这一句');
    assert.equal(side.signal.aborted, true);
    assert.equal((await pilot.rest()).skipped, 'busy');
    assert.deepEqual(model.requests.map(({role}) => role), ['main', 'side']);
    finish.resolve();
    assert.equal((await rest).skipped, 'interrupted');
    (await Promise.all([first, second])).forEach(ok);
  } finally {
    finish.resolve();
    await rest;
  }
  assert.equal(lateResult.ok, false);
  assert.equal(model.peak, 1);
  assert.deepEqual(model.requests.slice(2).map(r => r.context.主驾现在说), ['先听这一句', '再听这一句']);
  assert.equal(model.requests[2].thread, model.requests[0].issuedThread);
  assert.equal(model.requests[3].thread, model.requests[0].issuedThread);
  assert.ok(model.released.includes(side.issuedThread));
  assert.deepEqual(pilot.state().book, initialBook);
});

test('driver input can preempt a side turn before the model is dispatched', async t => {
  const model = fakeModel();
  const pilot = start(t, model);
  await pilot.say('有一条经历可整理');
  const rest = pilot.rest();
  const reply = pilot.say('但我还有一句');
  assert.equal((await rest).skipped, 'interrupted');
  ok(await reply);
  assert.deepEqual(model.requests.map(({role}) => role), ['main', 'main']);
  assert.equal(pilot.state().book.revision, 0);
});

test('callbacks retained from a finished turn cannot make a late cabin mutation', async t => {
  const model = fakeModel();
  const pilot = start(t, model);
  await pilot.say('这次不用调温');
  const before = pilot.state();
  const {invoke} = model.requests[0];
  assert.equal(invoke('set_temperature', {celsius: 30}).ok, false);
  assert.equal(invoke('read_history', {}).ok, false);
  assert.deepEqual(pilot.state(), before);
});

test('only a completed side turn publishes its private draft and note revision', async t => {
  const seen = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const model = fakeModel(async ({context, role, invoke}) => {
    if (role === 'side') {
      const write = invoke('revise_note', {key: '面包', text: '芝麻烧饼', sources: [1]});
      const notes = invoke('read_notes', {key: '面包'});
      const climate = invoke('set_temperature', {celsius: 30});
      seen.resolve({write, notes, climate});
      await finish.promise;
      return '主驾早上聊过面包。';
    }
    if (context.主驾现在说 === '继续聊') contains(context.自己的笔记, '芝麻烧饼');
    return '收到。';
  });
  const pilot = start(t, model);
  await pilot.say('今天吃了芝麻烧饼');
  const before = pilot.state();
  const rest = pilot.rest();
  try {
    const {write, notes, climate} = await seen.promise;
    ok(write);
    assert.equal(ok(notes).notes[0].text, '芝麻烧饼');
    assert.equal(climate.ok, false);
    assert.deepEqual(pilot.state().book, before.book);
    assert.deepEqual(pilot.state().car.climate, before.car.climate);
    assert.equal(pilot.state().entries, before.entries);
  } finally {
    finish.resolve();
    await rest;
  }
  const result = ok(await rest);
  assert.equal(result.revision, 1);
  assert.equal(result.through, before.entries);
  assert.equal(pilot.state().entries, before.entries);
  assert.equal(pilot.state().book.brief, '主驾早上聊过面包。');
  ok(await pilot.say('继续聊'));
  assert.equal(model.requests[2].thread, model.requests[0].issuedThread);
});

test('model failures and blank drafts discard note replacements and deletions', async t => {
  let edits = 0;
  const model = fakeModel(({role, invoke}) => {
    if (role === 'main') return '好。';
    if (++edits === 1) {
      ok(invoke('revise_note', {key: '雨伞', text: '蓝色折叠伞'}));
      return '保留这条。';
    }
    ok(invoke('revise_note', {key: '雨伞', text: ''}));
    ok(invoke('revise_note', {key: '错误替换', text: '未发布'}));
    if (edits === 2) throw new Error('模型未完成');
    return '  ';
  });
  const pilot = start(t, model);
  await pilot.say('今天带了蓝色折叠伞');
  ok(await pilot.rest());
  const saved = pilot.state().book;
  await pilot.say('再补一条');
  await assert.rejects(pilot.rest(), /模型未完成/);
  assert.deepEqual(pilot.state().book, saved);
  await assert.rejects(pilot.rest(), /空白草稿/);
  assert.deepEqual(pilot.state().book, saved);
});

test('a simulated vehicle restart opens a new thread with the same driver memory', async t => {
  const model = fakeModel(({role, context, invoke}) => {
    if (role === 'side') {
      ok(invoke('revise_note', {key: '本次趣事', text: '旧茶碟画着蓝鲸', sources: [1]}));
      return '门口花盆垫了个旧茶碟。';
    }
    if (context.主驾现在说 === '重启后的问题') {
      contains(context.自己的笔记, '蓝鲸');
      contains(ok(invoke('read_history', {contains: '旧茶碟'})).rows, '花盆下面');
    }
    return '收到。';
  });
  const pilot = start(t, model, {config: {recent: 0}});
  await pilot.say('我把旧茶碟垫在花盆下面');
  const old = pilot.state();
  ok(await pilot.rest());
  ok(await pilot.step({op: 'restart'}));
  assert.equal(pilot.state().car.profile, old.car.profile);
  assert.equal(pilot.state().car.boot, old.car.boot + 1);
  assert.equal(pilot.state().live, null);
  assert.ok(model.released.includes(old.live.thread));
  ok(await pilot.say('重启后的问题'));
  assert.equal(model.requests.at(-1).thread, null);
  assert.notEqual(pilot.state().live.thread, old.live.thread);
});

test('changing drivers isolates thread, history and notes, including after switching back', async t => {
  const model = fakeModel(({role, context, invoke}) => {
    if (role === 'side') {
      ok(invoke('revise_note', {key: '本人笔记', text: '甲的紫陶杯', sources: [1]}));
      return '甲的私有摘要';
    }
    if (context.主驾现在说 === '乙现在发言') {
      omits(context, '甲的');
      assert.deepEqual(ok(invoke('read_history', {contains: '甲的'})).rows, []);
      assert.deepEqual(ok(invoke('read_notes', {})).notes, []);
    }
    if (context.主驾现在说 === '甲又回来了') {
      omits(context, '乙现在发言');
      assert.deepEqual(ok(invoke('read_history', {contains: '乙现在发言'})).rows, []);
      contains(ok(invoke('read_history', {contains: '甲的'})).rows, '甲的紫陶杯');
      contains(ok(invoke('read_notes', {})).notes, '甲的紫陶杯');
    }
    return '收到。';
  });
  const pilot = start(t, model);
  await pilot.say('甲的紫陶杯忘在窗边');
  const first = pilot.state();
  ok(await pilot.rest());
  ok(await pilot.step({op: 'switch'}));
  assert.notEqual(pilot.state().car.profile, first.car.profile);
  assert.equal(pilot.state().live, null);
  await pilot.say('乙现在发言');
  const second = pilot.state();
  assert.equal(model.requests.at(-1).thread, null);
  assert.notEqual(second.live.thread, first.live.thread);
  ok(await pilot.step({op: 'switch', profile: first.car.profile}));
  assert.equal(pilot.state().live, null);
  await pilot.say('甲又回来了');
  assert.equal(model.requests.at(-1).thread, null);
  assert.ok(model.released.includes(first.live.thread));
  assert.ok(model.released.includes(second.live.thread));
});

test('an isolated once turn stays out of ongoing, background and restarted model inputs', async t => {
  const probe = '临时的冰原邮票';
  const response = '临时的火山明信片';
  const model = fakeModel(({role, context, invoke, tools}) => {
    const history = ok(invoke('read_history', {})).rows;
    if (context.模式 === '临时交谈') {
      assert.equal(context.主驾现在说, probe);
      assert.deepEqual(tools.map(tool => tool.name).sort(), ['read_history', 'read_notes']);
      contains(history, '长期话题');
      assert.equal(invoke('set_temperature', {celsius: 30}).ok, false);
      return response;
    }
    for (const item of [probe, response]) {
      omits(context, item);
      omits(history, item);
    }
    return role === 'side' ? '整理的是长期话题。' : '收到。';
  });
  const pilot = start(t, model);
  await pilot.say('长期话题');
  const before = pilot.state();
  assert.equal(ok(await pilot.step({op: 'once', text: probe})).text, response);
  const trial = model.requests.at(-1);
  assert.equal(trial.thread, null);
  assert.ok(model.released.includes(trial.issuedThread));
  assert.deepEqual(pilot.state().live, before.live);
  assert.equal(pilot.state().entries, before.entries);
  assert.equal(pilot.state().car.climate.left, before.car.climate.left);
  await pilot.say('继续先前的话');
  assert.equal(model.requests.at(-1).thread, before.live.thread);
  ok(await pilot.rest());
  ok(await pilot.step({op: 'restart'}));
  await pilot.say('重新启动后再聊');
  assert.equal(model.requests.at(-1).thread, null);
});

test('disk resume restores cabin settings, notes, history and an unplayed arrival reminder', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'duo-boundaries-'));
  let original;
  let resumed;
  try {
    const priorModel = fakeModel(({role, invoke}) => {
      if (role === 'side') {
        ok(invoke('revise_note', {key: '便条', text: '给绿萝换水', sources: [1]}));
        return '绿萝需要照料。';
      }
      ok(invoke('set_temperature', {celsius: 24, zone: 'driver'}));
      ok(invoke('set_destination', {id: 'office'}));
      ok(invoke('save_on_arrival', {place: 'office', text: '提醒我给绿萝换水'}));
      return '到达会提醒你。';
    });
    original = new Pilot({directory, model: priorModel, config: {idleMs: 0, recent: 2}});
    ok(await original.say('记得帮我照料绿萝'));
    ok(await original.rest());
    const saved = original.state();
    assert.equal(saved.reminders[0].status, 'pending');
    await original.close();

    const replacement = fakeModel(({context, invoke}) => {
      contains(context.自己的笔记, '给绿萝换水');
      contains(ok(invoke('read_history', {contains: '照料绿萝'})).rows, '记得帮我');
      return '我记得。';
    });
    resumed = new Pilot({directory, resume: true, model: replacement});
    assert.deepEqual(resumed.state(), {...saved, live: null});
    ok(await resumed.say('还记得原来的事吗'));
    assert.equal(replacement.requests[0].thread, null);
    assert.deepEqual(ok(await resumed.step({op: 'arrive', id: 'office'})).spoken, ['提醒我给绿萝换水']);
    assert.equal(resumed.state().reminders[0].status, 'done');
    assert.deepEqual(ok(await resumed.step({op: 'arrive', id: 'office'})).spoken, []);
  } finally {
    await resumed?.close();
    await original?.close();
    fs.rmSync(path.join(directory, 'drive.sqlite'), {force: true});
    fs.rmdirSync(directory);
  }
});
