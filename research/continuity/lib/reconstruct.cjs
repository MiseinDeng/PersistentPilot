'use strict';

const assert = require('node:assert/strict');
const {isDeepStrictEqual: same} = require('node:util');
const {Cabin} = require('../../../duo/cabin.cjs');
const memory = require('../../../duo/memory.cjs');

const devices = ['音乐播放', '导航语音', '后排阅读灯'];
const readTool = memory.tools.main.find(tool => tool.name === 'read_history');
const temperatureTool = memory.tools.main.find(tool => tool.name === 'set_temperature');
const switchTool = {type: 'function', name: 'set_switch', description: '切换一个模拟车内设备的开关。返回该设备变化前后的状态。',
  inputSchema: {type: 'object', properties: {item: {type: 'string', enum: devices},
    on: {type: 'boolean', description: '开启为 true，关闭为 false'}},
  required: ['item', 'on'], additionalProperties: false}, deferLoading: false};
const frontHint = '接着眼前的对话往下说。先弄清最新几句话改变了什么，缺的细节再从旧事中补。旧约定里的条件到了，只办现在仍然有效的那部分。不要因为听到熟悉的话，就恢复已经取消、替换或办过的安排。取消一件事不影响别的事。已有依据就直接接话或操作，无需回查。缺依据时再查，翻出的记录仍发生在过去。';
const writerHint = '你是澜行，负责给下一窗口的自己整理一份交接笔记。自己判断哪些事仍然值得留，怎样分项和排序。每项独立成句，重要的在前，不需连成文章。把原条件与当前结论写在一起，指代说清。改过的只留下现在有效的做法，已经结束的可简记状态，别复述成待办。注意谁说了什么、什么时候才算做完。留住有助于继续闲聊的细节与关联。可用 read_history 看保留下来的原话，缺依据时保留不确定。只整理，不操作。';
const writerFormat = '只输出 JSON 数组。新写的每一项都是形如 {"文":"一句交接","据":[1,3]} 的对象，据里选一至四个确实支持该项的原始对话行号，以备日后回查。能说明前因后果的原话优先，别把笔记编号当行号。最多八项，交接合计尽量在180字内，上限300字符，所选原话总共最多十二行。';
const reuseHint = '可原样沿用的旧项，直接输出它的笔记编号整数，程序会复制，不要重写。要改变的根据原话写新对象，不再需要的就不输出。';
const rewriteHint = '重新交完整数组，每项都写成对象。没有变化的可原样抄回。';
const caps = {small: {tokens: 1600, pairs: 96, bytes: 24576}, wide: {tokens: 6400, pairs: 96, bytes: 98304},
  full: {tokens: 16384, pairs: 128, bytes: 196608}};
const bytes = value => Buffer.byteLength(JSON.stringify(value));
const lines = rows => rows.map(([id, , speaker, text]) => `${id} ${speaker}：${text}`).join('\n');
const render = items => items.map(item => '- ' + item.text).join('\n');
const clip = items => Array.from(render(items)).length;
const unique = values => [...new Set(values)].sort((a, b) => a - b);
const blank = () => ({items: [], pins: [], brief: ''});

function fresh(policy) {
  return {policy, snapshot: new Cabin().snapshot(), switches: Object.fromEntries(devices.map(device => [device, true])),
    history: [], lineCosts: [], queue: [], active: {cut: 0, book: blank()}, pending: null};
}

function stateOf(cabin, switches) {
  const climate = cabin.state().climate;
  return {气温设定: {主驾: climate.left, 副驾: climate.right}, 开关: {...switches}};
}

function driveClock(state, round, gaps) {
  const cabin = new Cabin(state.snapshot);
  const reboot = round > 1 && (round - 1) % 24 === 0;
  const delay = reboot ? gaps[(round - 1) / 24] * 3600000 : 30000;
  assert(cabin.control('advance', {ms: delay}).ok);
  if (reboot) assert(cabin.control('restart').ok);
  const {boot, at, clock} = cabin.state();
  state.snapshot = cabin.snapshot();
  return {boot, at, clock, stamp: `第${1 + Math.floor((at + 30360000) / 86400000)}天 ${clock}`};
}

function windowView(state) {
  const through = state.history.length;
  const raw = state.history.slice(state.active.cut);
  const available = unique([...state.active.book.pins, ...state.queue.flatMap(entry => [entry.first, entry.first + 1])]);
  const visible = available.map(id => state.history[id - 1]);
  assert(raw.every(row => available.includes(row[0])), 'Unpublished text dropped from the recent queue');
  return {through, raw, visible};
}

function priorOf(state) {
  const {through} = windowView(state);
  return {through, turn: through / 2, cut: state.active.cut, pendingCut: state.pending?.cut ?? null,
    rawFrom: state.queue[0]?.first ?? null, recentTokens: state.queue.reduce((sum, item) => sum + item.tokens, 0),
    liveTokens: liveTokens(state), currentPins: state.active.book.pins, pendingPins: state.pending?.book.pins ?? []};
}

function liveTokens(state) {
  return state.queue.filter(entry => entry.first > state.active.cut).reduce((total, item) => total + item.tokens, 0);
}

function append(state, speaker, answer, calls, when, measured) {
  const first = state.history.length + 1;
  const writes = calls.filter(call => call.name !== 'read_history');
  const receipt = writes.length ? ' 〔本轮车控回执 ' + JSON.stringify(writes.map(call => call.result)) + '〕' : '';
  const pair = [[first, when.at, '主驾', `〔${when.stamp}〕${speaker}`], [first + 1, when.at, '澜行', answer + receipt]];
  const [tokens, driverTokens, assistantTokens] = measured;
  const cap = caps[state.policy];
  const entry = {first, tokens, bytes: bytes(pair)};
  assert(tokens <= cap.tokens && entry.bytes <= cap.bytes);
  state.history.push(...pair);
  state.lineCosts.push(driverTokens, assistantTokens);
  state.queue.push(entry);
  const sum = field => state.queue.reduce((total, item) => total + item[field], 0);
  while (state.queue.length > cap.pairs || sum('tokens') > cap.tokens || sum('bytes') > cap.bytes) state.queue.shift();
  windowView(state);
}

function frontRequest(state, when, utterance, options) {
  const {through, raw} = windowView(state);
  const first = [`模拟驻车，${when.stamp}，本车第${when.boot}次启动，同一位主驾。`,
    '此刻车况 ' + JSON.stringify(stateOf(new Cabin(state.snapshot), state.switches))];
  const last = '现在 主驾：' + utterance;
  const history = options.continued ? [`先前实际对话可查档到第 ${through} 条`] :
    [`早先的交接笔记（只到第 ${state.active.cut} 条，可能已变）`, state.active.book.brief || '（空）',
      `之后的实际对话（可查档到第 ${through} 条）`, lines(raw)];
  return {role: 'main', instructions: memory.instructions.main + frontHint + (options.extra ?? ''),
    prompt: [...first, ...history, last].join('\n'), tools: [readTool, switchTool, temperatureTool]};
}

function writerRequest(state, mode, extra = '') {
  const {raw} = windowView(state);
  const old = state.active.book;
  const fields = {};
  if (mode !== 'seed') {
    fields.上次交接 = old.items.map(({text, refs}, index) => ({笔记编号: index + 1,
      ...(mode === 'p' ? {} : {文: text}), 依据行号: refs}));
    if (mode !== 'a') fields.保留的原话 = lines(old.pins.map(id => state.history[id - 1]));
  }
  fields.新增原话 = lines(raw);
  const instructions = writerHint + writerFormat + (mode === 'seed' ? '' : mode === 'a' ? rewriteHint : reuseHint) + extra;
  return {role: 'side', instructions, prompt: JSON.stringify(fields), tools: [readTool]};
}

function parseNote(text) {
  const candidate = text.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/gi, '');
  if (Buffer.byteLength(candidate) > 16384) return null;
  try { return JSON.parse(candidate); } catch { return null; }
}

function projectNote(state, mode, answer) {
  const parsed = parseNote(answer);
  const available = new Set(windowView(state).visible.map(row => row[0]));
  const flags = [], moves = [], items = [], used = new Set();
  let pins = [];
  const choices = Array.isArray(parsed) ? parsed : [];
  if (!Array.isArray(parsed)) flags.push('invalid output');
  if (choices.length > 8) flags.push('too many items');
  for (const [index, choice] of choices.slice(0, 8).entries()) {
    let text, refs, copied = null;
    if (Number.isInteger(choice) && ['l', 'p'].includes(mode) && choice >= 1 &&
      choice <= state.active.book.items.length && !used.has(choice)) {
      used.add(choice);
      copied = choice;
      ({text, refs} = state.active.book.items[choice - 1]);
      assert(refs.every(id => available.has(id)));
    } else if (typeof choice?.文 === 'string' && choice.文.trim()) {
      text = choice.文.trim().replace(/[\r\n]+/g, ' ');
      refs = choice.据;
      if (!Array.isArray(refs) || refs.length < 1 || refs.length > 4 ||
        refs.some(id => !Number.isSafeInteger(id) || !available.has(id))) {
        flags.push('bad references ' + index);
        refs = [];
      }
    } else {
      flags.push('invalid item ' + index);
      continue;
    }
    const item = {text, refs: unique(refs)};
    if (clip([...items, item]) > 300) {
      flags.push('too long ' + index);
      continue;
    }
    const projected = unique([...pins, ...item.refs]);
    const tokenCost = projected.reduce((sum, id) => sum + state.lineCosts[id - 1], 0);
    if (projected.length > 12 || tokenCost > 384 || bytes(projected.map(id => state.history[id - 1])) > 2048) {
      flags.push('sources over cap ' + index);
      item.refs = [];
    } else pins = projected;
    items.push(item);
    moves.push(copied);
  }
  assert.deepEqual(pins, unique(items.flatMap(item => item.refs)));
  return {book: {items, pins, brief: render(items)}, flags, moves};
}

function findHistory(visible, through, args) {
  const {from = 1, to = through, contains = ''} = args ?? {};
  if (!args || Object.keys(args).some(key => !['from', 'to', 'contains'].includes(key)) ||
    !Number.isSafeInteger(from) || from < 1 || !Number.isSafeInteger(to) || to < 0 ||
    typeof contains !== 'string' || contains.length > 256) return {ok: false, message: '请核对查找范围。'};
  if (from > to || from > through) return {ok: false, message: `这次最晚到第 ${through} 条。`};
  const filtered = visible.filter(row => row[0] >= from && row[0] <= to && row[3].toLowerCase().includes(contains.toLowerCase()));
  const newest = args.from === undefined;
  const rows = newest ? filtered.slice(-20) : filtered.slice(0, 20);
  const more = filtered.length > rows.length;
  const result = {ok: true, through, rows, more};
  if (visible[0]?.[0] !== 1) result.可读起点 = visible[0]?.[0] ?? null;
  if (more) result.next = newest ? {to: rows[0][0] - 1, contains} : {from: rows.at(-1)[0] + 1, to, contains};
  if (visible.length < through) result.说明 = '历史只保留了部分原话。';
  return result;
}

// Replay one recorded page against a caller-supplied, already time-bounded view.
function historyPage({through, raw, visible}, args, style, utterance, attempt = 1) {
  if (attempt > 2) return {ok: false, message: '本次翻阅已用完，请依据手边材料回应。'};
  assert(visible.every((row, index) => row[0] <= through && (!index || visible[index - 1][0] < row[0])));
  const result = visible.length ? findHistory(visible, through, args) : {ok: true, through, rows: [], more: false};
  if (result.ok && style === 'live') {
    return {...result, 此页是先前的记录: true, 交接以后的实际对话: lines(raw), 现在主驾说: utterance};
  }
  return result;
}

function switchDevice(switches, args, index) {
  const {item, on} = args;
  if (!devices.includes(item) || typeof on !== 'boolean' || Object.keys(args).length !== 2) {
    return {ok: false, message: '核对设备名和开关状态'};
  }
  const previous = switches[item];
  switches[item] = on;
  return {ok: true, receipt: '开关' + (4 + index), item, previous, on};
}

function replayCalls(state, record, style, utterance) {
  const {through, raw, visible} = windowView(state);
  const cabin = new Cabin(state.snapshot);
  const switches = {...state.switches};
  const before = stateOf(cabin, switches);
  assert.deepEqual(before, record.before);
  assert.deepEqual(visible.map(row => row[0]), record.info.visible);
  let lookups = 0;
  let flips = 0;
  let changedWithin = false;
  const trace = [];
  for (const call of record.calls) {
    const {name, args} = call;
    assert(record.request.tools.some(tool => tool.name === name));
    const start = stateOf(cabin, switches);
    let result;
    if (name === 'set_temperature') result = cabin.act(name, args);
    else if (name === 'set_switch') result = switchDevice(switches, args, flips++);
    else {
      assert.equal(name, 'read_history');
      result = historyPage({through, raw, visible}, args, style, utterance, ++lookups);
    }
    assert.deepEqual(result, call.result, `${record.key} ${name} receipt`);
    const after = stateOf(cabin, switches);
    changedWithin ||= !same(start, after);
    trace.push({name, args, result, before: start, after});
  }
  const after = stateOf(cabin, switches);
  assert.deepEqual(after, record.after);
  const wire = record.wire ?? record.calls;
  const rejected = wire.filter(call => !call.args || Array.isArray(call.args) || typeof call.args !== 'object');
  for (const call of rejected) assert.deepEqual(call.result, {ok: false, error: 'INVALID_TOOL_ARGUMENTS'});
  assert.deepEqual(wire.filter(call => call.args && !Array.isArray(call.args) && typeof call.args === 'object'), record.calls);
  return {before, after, switches, snapshot: cabin.snapshot(), changedWithin, trace, rejected};
}

module.exports = {fresh, driveClock, windowView, priorOf, liveTokens, append, frontRequest, writerRequest,
  projectNote, historyPage, replayCalls};
