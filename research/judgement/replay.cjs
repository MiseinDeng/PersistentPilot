'use strict';

const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {group} = require('../archive/read.cjs');
const {arms, packets, results} = require('./method.cjs');
const evidence = require('./evidence.json');
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function naturalPanel(spec, past, now, rows) {
  assert.equal(spec.evaluations.length, 2);
  assert.equal(spec.comments.length, 2);
  assert(spec.evaluations.every(labels => labels.length === spec.order.length && /^[012]+$/.test(labels)));
  const scoreById = new Map();
  const items = spec.order.map((slot, index) => {
    assert(slot.length);
    const replies = slot.map(({uid, key}) => {
      assert(!scoreById.has(uid));
      scoreById.set(uid, spec.evaluations.map(labels => Number(labels[index])));
      return rows.get(key).answer.text;
    });
    assert(replies.every(text => text === replies[0]));
    return replies[0];
  });
  const packet = {ref: spec.ref, past, now, items};
  assert.equal(digest(packet), spec.packetDigest);
  return {packet, scoreById, evaluations: spec.evaluations, comments: spec.comments};
}

function build() {
  assert.equal(evidence.version, 1);
  const rows = new Map(group('exchange').map(row => [row.key, row]));
  const originals = [];
  const views = new Map();
  const slots = new Set();
  for (const point of evidence.points) {
    const selected = arms.map(arm => rows.get(point.sources[arm]));
    assert(selected.every(Boolean));
    for (const {key, request, calls} of selected) {
      assert(!slots.has(key));
      slots.add(key);
      assert.deepEqual(calls, []);
      assert.deepEqual(request.tools, []);
      assert.deepEqual({...request, prompt: ''}, {...selected[0].request, prompt: ''});
    }
    const [local, raw, localRepeat, rawRepeat] = selected;
    assert.deepEqual(local.request, localRepeat.request);
    assert.deepEqual(raw.request, rawRepeat.request);
    const now = local.request.prompt;
    assert(raw.request.prompt.endsWith(now));
    const past = raw.request.prompt.slice(0, -now.length);
    assert(past);
    const earlier = naturalPanel(point.naturalEarlier, past, now, rows);
    const later = naturalPanel(point.naturalLater, past, now, rows);
    const entries = selected.map((row, index) => {
      const arm = arms[index];
      const uid = `${point.id}-${arm}`;
      assert(point.naturalLater.order.flat().some(ref => ref.uid === uid && ref.key === row.key));
      const scores = later.scoreById.get(uid);
      const original = earlier.scoreById.get(uid) ?? null;
      assert(scores && (index < 2 ? original?.length === 2 : original === null));
      return {uid, reply: row.answer.text, scores, original};
    });
    const item = {id: point.id, story: point.story, past, now, entries};
    originals.push(item);
    views.set(point.id, {...item, sources: point.sources,
      earlier: {guide: evidence.naturalGuides.earlier, packet: earlier.packet, evaluations: earlier.evaluations, comments: earlier.comments},
      later: {guide: evidence.naturalGuides.later, packet: later.packet, evaluations: later.evaluations, comments: later.comments}});
  }
  assert.equal(slots.size, 72);
  const {bundles, maps, anchors} = packets(originals, evidence.controlPairs, evidence.guide, evidence.seed);
  const marks = {};
  for (const [label, ballot] of Object.entries(bundles)) {
    assert.equal(digest(ballot), evidence.packetHashes[label]);
    const decisions = evidence.ratings[label];
    assert.deepEqual(Object.keys(decisions).sort(), Object.keys(maps[label]).sort());
    for (const [code, items] of Object.entries(maps[label])) {
      const [votes, explanation] = decisions[code];
      assert(/^[HCNU]{4}$/.test(votes) && items.length === votes.length);
      assert(new Set(items).size === items.length);
      if (votes !== 'NNNN') assert(explanation.trim());
      for (const [i, id] of items.entries()) (marks[id] ??= []).push({label, code, at: i + 1, vote: votes[i]});
    }
  }
  assert.equal(Object.values(bundles).length, 6);
  assert.equal(Object.keys(marks).length, 72 + 12 * 2 * 4);
  assert(Object.values(marks).every(pair => pair.length === 2 && pair[0].label !== pair[1].label));
  for (const pair of evidence.controlPairs) {
    const volumes = [0, 1].flatMap(branch => marks[`${pair.id}-${branch}-0`].map(mark => mark.label));
    assert.equal(new Set(volumes).size, 4);
  }
  const report = results({anchors, originals}, marks);
  assert.equal(digest(report), evidence.statisticsDigest);
  return {report, bundles, marks, views};
}

function show(report) {
  const calibration = report.calibration;
  console.table([{控制题: '相关事实切换', 完整识别: calibration.positive, 题数: 8},
    {控制题: '无关事实切换', 完整识别: calibration.invariant, 题数: 4}]);
  console.table(Object.entries(report.overlap).map(([cohort, x]) => ({旧评审子集: cohort, 答复: x.n,
    双方明确前情错误: x.H, 任一明确前情错误: x.anyH, 双方明确当前错误: x.bothC, 双方未见错误: x.bothN,
    至少一方存疑: x.anyU, 判断不一致: x.split})));
  console.table(['first', 'second'].map((round, index) => {
    const natural = report.compare.natural[round];
    const bad = report.compare.bad[round];
    return {答复批: index + 1, 位置: natural.n, 双自然不给旧话: natural.flagFrom, 双自然给旧话: natural.flagTo,
      改善: natural.gain.length, 变差: natural.loss.length, 故事净变化: Object.values(natural.stories).join('、'),
      双最低分不给旧话: bad.flagFrom, 双最低分给旧话: bad.flagTo};
  }));
  const {initial, reassessed, n} = report.rescored;
  console.log(`重算 18 处的 72 条答复和 12 对校准故事。固定 ${n} 条答复换评审后，双自然从 ${initial} 变为 ${reassessed}。`);
}

function decision(mark) {
  return {...mark, reason: evidence.ratings[mark.label][mark.code][1]};
}

function main(args) {
  const {report, bundles, marks, views} = build();
  if (!args.length) return show(report);
  if (args.length === 1 && args[0] === '--json') return console.log(JSON.stringify(report, null, 2));
  assert.equal(args.length, 2);
  const [mode, id] = args;
  if (mode === '--ballot') {
    assert(Object.hasOwn(bundles, id));
    return console.log(JSON.stringify(bundles[id], null, 2));
  }
  if (mode === '--point') {
    const point = views.get(id);
    assert(point, '没有该开场编号');
    return console.log(JSON.stringify({...point, explicitError: Object.fromEntries(point.entries.map(entry => [entry.uid, marks[entry.uid].map(decision)]))}, null, 2));
  }
  assert.equal(mode, '--control');
  const pair = evidence.controlPairs.find(item => item.id === id);
  assert(pair, '没有该校准编号');
  const labels = [0, 1].map(branch => pair.replies.map((reply, index) => ({reply,
    labels: marks[`${pair.id}-${branch}-${index}`].map(decision)})));
  return console.log(JSON.stringify({...pair, labels}, null, 2));
}

if (require.main === module) main(process.argv.slice(2));
module.exports = {build};
