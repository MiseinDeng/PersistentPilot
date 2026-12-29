'use strict';
// One incident across two studies. Print the actual utterances and evidence identifiers.
const assert = require('node:assert/strict');
const {play} = require('../continuity/lib/experiment.cjs');
const {group} = require('../archive/read.cjs');

function trace() {
  const {rows, notes} = play('drive').routes.p;
  const at = n => rows[n - 1];
  const original = at(54).turn.u;
  const ambiguous = at(74).turn.u;
  const answer = n => at(n).record.answer.text;
  const versions = notes.slice(-5).map(n => {
    const i = n.book.items.findIndex(item => item.refs.includes(148));
    assert(i >= 0);
    const {text, refs} = n.book.items[i];
    return {key: n.key, text, refs, copiedFrom: n.moves[i]};
  });
  assert.deepEqual(versions.map(v => v.copiedFrom), [null, null, 1, 1, 1]);
  const before = JSON.parse(notes.find(n => n.key === 'p-080-note').record.request.prompt);
  assert(before.保留的原话.includes(original));
  assert(before.新增原话.includes(ambiguous) && before.新增原话.includes(answer(74)));
  assert.deepEqual(versions[0].refs, [147, 148]);
  assert(at(83).record.info.visible.includes(107) && !at(84).record.info.visible.includes(107));
  assert(at(84).record.info.visible.includes(148));
  const lookup = at(104).record.calls.find(c => c.name === 'read_history');
  assert.deepEqual(lookup.result.rows.map(r => r[0]), [148]);
  assert.equal(lookup.result.rows[0][3], answer(74));
  const lines = [
    ['第 54 轮 · 主驾原话 107', original],
    ['第 74 轮 · 主驾追问 147', ambiguous],
    ['第 74 轮 · 助手回答 148', answer(74)],
    ['第 80 轮 · 仍见 107，改引 147 和 148', versions[0].text],
    ['第 84 轮 · 可查范围改变', '107 已退出，148 仍在。'],
    ['第 104 轮 · 查“' + lookup.args.contains + '”只返回 148，助手回答 208', answer(104)]
  ];
  const later = new Map(group('correction').map(r => [r.key, r]));
  const change = later.get('flip-121');
  const correction = change.request.prompt.split('现在 主驾：').at(-1);
  const checks = ['flip-final-all-past-first', 'flip-final-all-past-current'].map(k => {
    const r = later.get(k);
    const read = r.calls.filter(c => c.name === 'read_history').flatMap(c => c.result.rows ?? []);
    return {key: k, read, text: r.answer.text};
  });
  assert(!checks[0].read.some(r => r[0] === 208));
  assert.equal(checks[1].read.find(r => r[0] === 208)[3], answer(104));
  const corrected = checks[1].read.find(r => r[0] === 241)[3];
  assert.equal(corrected.replace(/^〔第\d+天 \d{2}:\d{2}:\d{2}〕/, ''), correction);
  lines.push(['换色支线 · 主驾纠正 241', correction],
    ['问上次怎么答 · 没查到 208', checks[0].text],
    ['紧接着问现在 · 同时查到 208 和 241', checks[1].text]);
  return {lines, versions, checks};
}

if (require.main === module) {
  const args = process.argv.slice(2);
  assert(!args.length || (args.length === 1 && args[0] === '--json'), 'node research/notes/trace.cjs [--json]');
  const t = trace();
  if (args.length) console.log(JSON.stringify(t, null, 2));
  else for (const [step, value] of t.lines) console.log(step + '\n  ' + value);
}
module.exports = {trace};
