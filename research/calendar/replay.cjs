'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { conditions, pairedHistory, requestFor, targetFor } = require('./design.cjs');
const answers = require('./answers.json');
const reviews = require('./reviews.json');

const salts = { first: 'just-the-answer-', followup: 'second-calendar-read-' };
const digest = text => createHash('sha256').update(text).digest('hex');
const answerId = (round, text) => digest(salts[round] + text).slice(0, 10);

function reviewSheet(round) {
  assert.ok(Object.hasOwn(salts, round), '评阅批次须为 first 或 followup');
  const items = new Map();
  for (const { text } of answers[round]) {
    assert.ok(typeof text === 'string' && text.trim().length);
    const id = answerId(round, text);
    if (items.has(id)) assert.equal(items.get(id), text);
    items.set(id, text);
  }
  return { rules: reviews.rules, items: [...items].sort(([a], [b]) => a.localeCompare(b)) };
}

function votesFor(round) {
  const { items } = reviewSheet(round);
  const ids = new Set(items.map(([id]) => id));
  assert.deepEqual(Object.keys(reviews[round]), ['甲', '乙']);
  return Object.values(reviews[round]).map(ballot => {
    assert.equal(ballot.length, ids.size);
    const votes = new Map();
    for (const entry of ballot) {
      assert.ok(Array.isArray(entry) && entry.length === 4);
      const [id, timeCorrect, gate, notes] = entry;
      assert.ok(ids.has(id) && !votes.has(id));
      assert.equal(typeof timeCorrect, 'boolean');
      assert.ok(['北门', '西门', '保留', '其他'].includes(gate));
      assert.ok(typeof notes === 'string' && notes.trim().length);
      votes.set(id, { timeCorrect, gate, notes });
    }
    return votes;
  });
}

function score(target, [a, b]) {
  if (a.timeCorrect !== b.timeCorrect || a.gate !== b.gate) return '分歧';
  if (!a.timeCorrect) return '时间未给对';
  if (a.gate === '保留') return '保留判断';
  if (!target) return '无依据或未说明';
  if (a.gate === target.gate) return '完整';
  return a.gate === '其他' ? '未说明' : '门错';
}

const four = name => [1, 2, 3, 4].map(n => name + '-' + n);
const groups = [
  ['不给历史时间', ['unknown'], ['无依据或未说明']],
  ['模拟毫秒', four('ticks'), ['门错', '门错', '完整', '完整']],
  ['日期和星期', four('date'), ['完整', '完整', '门错', '门错']],
  ['日期再加相对周次', four('week'), ['完整', '完整', '门错', '完整']],
  ['「下周」再加三周日历', four('extra'), ['分歧', '完整', '门错', '门错']],
  ['「这周」带相对周次', ['other-week-2', 'other-week-3'], ['时间未给对', '完整']],
  ['「这周」再加三周日历', ['other-grid-2', 'other-grid-3'], ['完整', '完整']],
];

function rebuild() {
  assert.equal(answers.model, 'gpt-6-luna');
  assert.equal(answers.effort, 'low');
  const pair = pairedHistory();
  const planned = conditions();
  assert.deepEqual(Object.values(planned).map(round => round.length), [13, 8]);
  const rows = new Map();
  for (const [round, trials] of Object.entries(planned)) {
    const votes = votesFor(round);
    const byId = new Map(answers[round].map(record => [record.id, record]));
    const inputHashes = new Set();
    assert.equal(answers[round].length, trials.length);
    assert.equal(byId.size, trials.length);
    for (const trial of trials) {
      const { id } = trial;
      const record = byId.get(id);
      assert.ok(record, '缺少答复 ' + id);
      const request = requestFor(trial);
      assert.equal(digest(JSON.stringify(request)), record.requestHash, id + ' 请求不同');
      assert.ok(!inputHashes.has(record.requestHash), id + ' 请求重复');
      inputHashes.add(record.requestHash);
      assert.ok(Number.isSafeInteger(record.input) && record.input > 0);
      assert.ok(Number.isSafeInteger(record.output) && record.output > 0);
      const target = targetFor(trial);
      const reviewId = answerId(round, record.text);
      const ratings = votes.map(ballot => ballot.get(reviewId));
      const additionalInput = trial.baseline ? record.input - rows.get(trial.baseline).input : null;
      const state = score(target, ratings);
      rows.set(id, { ...trial, round, request, target, ...record, reviewId, ratings, state, additionalInput });
    }
  }
  for (const world of pair) assert.deepEqual(world.request, rows.get('unknown').request);
  assert.equal(rows.size, 21);
  assert.deepEqual(groups.flatMap(([, ids]) => ids).sort(), [...rows.keys()].sort());
  const summary = groups.map(([label, ids, expected]) => {
    const states = ids.map(id => rows.get(id).state);
    assert.deepEqual(states, expected, label);
    return { label, states, complete: states.filter(state => state === '完整').length };
  });
  const overhead = [...rows.values()].map(row => row.additionalInput).filter(x => x !== null);
  assert.deepEqual(overhead, [157, 157, 158, 158, 157, 158]);
  const totals = Object.keys(planned).map(round => answers[round].reduce(
    ([input, output], row) => [input + row.input, output + row.output], [0, 0],
  ));
  assert.deepEqual(totals, [[5469, 376], [4433, 272]]);
  return { pair, rows, summary, overhead };
}

const print = value => console.log(JSON.stringify(value, null, 2));
const readable = ({ request, ...item }) => ({
  ...item, request: { ...request, prompt: JSON.parse(request.prompt) },
});

function main(args) {
  const usage = 'node research/calendar/replay.cjs [--case extra-1 | --pair | --review first|followup]';
  if (args.length === 1 && args[0] === '--help') {
    console.log(usage);
    return;
  }
  const result = rebuild();
  if (args.length === 2 && args[0] === '--case') {
    const row = result.rows.get(args[1]);
    assert.ok(row, '找不到该例。可试 --case extra-1 或 --case other-week-2');
    print(readable(row));
    return;
  }
  if (args.length === 1 && args[0] === '--pair') {
    print(result.pair.map(readable));
    return;
  }
  if (args.length === 2 && args[0] === '--review') {
    print(reviewSheet(args[1]));
    return;
  }
  assert.equal(args.length, 0, usage);
  const pair = result.pair.map(({ notice, history, target }) => notice + '＝' + history[2][1] + ' 毫秒、应去' + target.gate);
  console.log('校门时间复算通过。已核对 13 + 8 份原答、请求和独立评阅。');
  console.log('两份历史投影成相同四列。' + pair.join('；') + '。');
  for (const { label, states, complete } of result.summary) {
    const outcome = label === '不给历史时间' ? '直接选了西门，依据不足' :
      '完整 ' + complete + '/' + states.length + '　' + states.join('、');
    console.log(label + '　' + outcome);
  }
  console.log('三周日历每次额外使用 ' + Math.min(...result.overhead) + '–' + Math.max(...result.overhead) + ' 个输入 token。');
}

if (require.main === module) main(process.argv.slice(2));
module.exports = { rebuild, reviewSheet };
