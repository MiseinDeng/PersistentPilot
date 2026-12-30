'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const {catalogue, clocks, load} = require('../research/encounter/roads.cjs');
const {generate} = require('../research/encounter/history.cjs');
const {request, parse, interpret} = require('../research/encounter/evening.cjs');
const {choose, fresh, labels} = require('../research/encounter/entries.cjs');
const {blind} = require('../research/encounter/evidence.cjs');

test('parking decisions use the prefix available on that trip, without future questions or targets', () => {
  const t = catalogue().find(v => v.key === 'yu/mixed');
  const costs = clocks[t.key].tokens, limit = t.days[30].at(-1);
  const cut = generate(t.rows.slice(0, limit), costs.slice(0, limit));
  assert.deepEqual(cut, generate(t.rows, costs).slice(0, 31));
  const req = request(t.rows, cut.at(-1));
  const {past, today} = JSON.parse(req.prompt);
  assert.ok(past.every(r => r[1] < 31) && today.every(r => r[1] === 31));
  assert.deepEqual(Object.keys(JSON.parse(req.prompt)), ['past', 'today']);
  assert.ok(past.some(r => r[0] === 23) && today.some(r => r[0] === 100));
  assert.equal(req.thread, null);
  assert.deepEqual(req.tools, []);
  const record = load('selections').answers.find(x => x.key === 'yu-31');
  assert.deepEqual(parse(record.text, req), {pair: [23, 100], status: 'linked'});
});

test('post-hoc parsing is restricted to exact visible IDs, sides and trip numbers', () => {
  const req = {prompt: JSON.stringify({past: [[23, 7]], today: [[100, 31]]})};
  for (const pair of [[[23,100]], [[23,7],[100,31]]]) {
    const body = JSON.stringify({pair});
    assert.equal(parse(body, req).status, 'invalid');
    assert.deepEqual(interpret(body, req).pair, [23,100]);
  }
  for (const pair of [[[23,8],[100,31]], [[100,23]], [[24,100]], [23,99], ['23',100], [23,23]]) {
    assert.equal(interpret(JSON.stringify({pair}), req).status, 'invalid');
  }
  for (const bad of ['{"pair":[23,100],"other":true}', 'bad json', '{}']) {
    assert.equal(interpret(bad, req).status, 'invalid');
  }
  assert.equal(interpret('{"pair":[]}', req).status, 'empty');
});

test('the school gate source pair is present but neither page determines the date of the notice', () => {
  const caseSet = fresh().find(x => x.id === 'jin');
  const {id,key,rows,qs} = caseSet, q = qs[1];
  const d = choose(rows, clocks[key].tokens, q.q);
  const item = labels(id, 1, d, q);
  assert.deepEqual(item.pair, [12,95]);
  const {hash} = require('../research/encounter/roads.cjs');
  for (const name of ['ask', 'visible']) {
    const delivery = item.pages[name];
    assert.ok(delivery.both);
    const past = blind(rows, delivery.ids);
    const check = load('jin').later[1].why.replace(/第\s*\d+\s*趟/gu,'一段记录');
    const key = hash(['past-inspection-2026', {question: q.q, check, past}]).slice(0,10);
    const votes = Object.values(load('votes')).flat().filter(row => row[0] === key);
    assert.equal(votes.length, 2);
    assert.ok(votes.every(([,v]) => v !== 'enough'));
  }
});
