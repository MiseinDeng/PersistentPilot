'use strict';

const assert = require('node:assert/strict');
const { ranker } = require('./rank.cjs');
const rows = require('./history.json');
const preparation = require('./preparation.json');
const questions = require('./questions.json');
const record = require('./record.json');
const totals = require('./totals.json');

const sides = ['a', 'b'];
const contrastMethods = ['bm', 'raw', 'index', 'bridge'];
const passageMethods = ['allBM', 'after'];
const hit = (ids, refs) => ids.some(id => refs.includes(id));
const count = (list, test) => list.filter(test).length;
const quote = n => rows[n - 1]?.slice(0, 4) ?? null;
const traceById = new Map(record.map(row => [row.id, row]));

function play(rank, lead, aside, ask, chat) {
  const first = rank(lead);
  const second = rank(aside, [lead], first.store);
  return {
    first, second,
    question: rank(ask, [lead, aside], second.store),
    quiet: rank(chat, [lead, aside], second.store),
    without: rank(ask, [lead], first.store),
  };
}

function deliver(order, expand = false) {
  const first = order[0];
  const neighbors = expand && first ? [first - 1, first + 1]
    .filter(id => rows[id - 1]?.[1] === rows[first - 1][1]) : [];
  const candidates = [...new Set(first ? [first, ...neighbors, ...order] : [])].slice(0, 8);
  let tokens = 0;
  const ids = [];
  for (const id of candidates) {
    const cost = rows[id - 1][4];
    if (tokens + cost > 256) break;
    tokens += cost;
    ids.push(id);
  }
  assert.ok(!first || ids.includes(first));
  assert.ok(neighbors.every(n => ids.includes(n)));
  return { top: first ?? null, ids: ids.sort((a, b) => a - b), tokens };
}

function checkOne(rank, item, side, alternatives) {
  const { id, aside, ask, chat } = item;
  const { lead, answer, reviews, sources } = item[side];
  const other = item[side === 'a' ? 'b' : 'a'].sources;
  const saved = traceById.get(id + side);
  const frames = play(rank, lead, aside, ask, chat);
  const top = (frame, method) => frame.order[method][0] ?? null;
  const has = ids => hit(ids, sources);
  for (const [step, frame] of Object.entries(frames)) {
    const context = id + side + ' ' + step;
    for (const [method, order] of Object.entries(frame.order)) {
      assert.deepEqual(order.slice(0, 4), saved.steps[step].top[method], context + ' ' + method);
    }
    assert.deepEqual(frame.store, saved.steps[step].store, context + ' 候选');
  }

  const accepted = reviews.every(r => r.kind === 'clear' && has(r.refs) && !hit(r.refs, other));
  assert.equal(accepted, saved.accepted, id + side + ' 出处复核');
  const before = frames.second.store.bridge.map(t => t[0]);
  const beforePlain = frames.second.store.raw.map(t => t[0]);
  const first = frames.first.store.bridge.map(t => t[0]);
  const final = frames.question.order;
  const orders = {
    before, beforePlain, after: final.bridge.slice(0, 8), afterPlain: final.raw.slice(0, 8),
    allBM: final.bm.slice(0, 8), insideBM: final.bm.filter(id => before.includes(id)),
    plainInsideBM: final.bm.filter(id => beforePlain.includes(id)),
  };
  assert.deepEqual(orders, saved.orders, id + side + ' 扩展排序');
  const pages = {};
  for (const key of passageMethods) {
    for (const extend of [false, true]) {
      const name = key + (extend ? 'Near' : '');
      const { votes, ...archived } = saved.pages[name];
      const page = deliver(orders[key], extend);
      assert.deepEqual(page, archived, id + side + ' ' + name);
      for (const { category, refs } of votes) {
        assert.ok(['enough', 'partial', 'ambiguous', 'absent'].includes(category));
        assert.ok(refs.every(n => page.ids.includes(n)) && new Set(refs).size === refs.length);
        if (category === 'enough') assert.ok(refs.length);
        if (category === 'absent') assert.equal(refs.length, 0);
      }
      assert.equal(votes.length, 2);
      pages[name] = {
        ...page, votes, sufficient: votes.every(vote => vote.category === 'enough'),
        designated: has(page.ids), opposite: hit(page.ids, other),
      };
    }
  }
  const interventions = new Map();
  const alternativesById = new Map(alternatives.map(({id, aside}) => [id, aside]));
  for (const [alternative, text] of alternativesById) {
    const middle = text === aside ? frames.second : rank(text, [lead], frames.first.store);
    const frame = text === aside ? frames.question : rank(ask, [lead, text], middle.store);
    const index = questions.findIndex(q => q.id === alternative);
    for (const method of contrastMethods) {
      assert.equal(top(frame, method), saved.changed[method][index], id + side + '/' + alternative + ' ' + method);
    }
    interventions.set(alternative, {
      text,
      candidates: middle.store.bridge.map(t => t[0]),
      order: Object.fromEntries(contrastMethods.map(m => [m, frame.order[m].slice(0, 8)])),
    });
  }
  const bridgeMiss = !has(final.bridge.slice(0, 1));
  return {
    id: id + side, lead, aside, ask, chat, answer, sources, other, reviews, accepted,
    frames, orders, pages, interventions,
    bridgeMiss, linked: has(preparation.linked.bridge),
    reason: bridgeMiss ? (has(before) ? 'waiting' : has(first) ? 'displaced' : 'absent') : null,
  };
}

function aggregate(pairs, select) {
  const subset = pairs.filter(pair => pair.every(select));
  const list = subset.flat();
  const together = test => count(subset, pair => pair.every(test));
  const rank = (row, method, n) => row.frames.question.order[method].slice(0, n);
  const hitAt = (row, method, n) => hit(rank(row, method, n), row.sources);
  const rankings = Object.fromEntries(Object.keys(totals.rankings.all).map(method => [
    method, [
      count(list, r => hitAt(r, method, 1)),
      together(r => hitAt(r, method, 1)),
      together(r => hitAt(r, method, 4)),
      together(r => hitAt(r, method, 4) && !hit(rank(r, method, 4), r.other)),
    ],
  ]));
  const pages = Object.fromEntries(['allBM', 'allBMNear', 'after', 'afterNear'].map(method => {
    const has = (row, key) => row.pages[method][key];
    return [method, {
      sufficient: count(list, row => has(row, 'sufficient')),
      paired: together(row => has(row, 'sufficient')),
      pairedDesignated: together(row => has(row, 'designated')),
      sufficientAndBoth: count(list, row =>
        has(row, 'sufficient') && has(row, 'designated') && has(row, 'opposite')),
    }];
  }));
  return { pairs: subset.length, sides: list.length, rankings, pages };
}

function diagnose(pairs) {
  const list = pairs.flat();
  const selected = list.filter(r => r.reason === 'waiting');
  const focusHit = (r, ids) => hit(ids, r.sources);
  const missed = {
    n: selected.length,
    firstFour: count(selected, r => focusHit(r, r.frames.first.order.bridge.slice(0, 4))),
    unchanged: count(selected, r => r.orders.after[0] === r.frames.without.order.bridge[0]),
    first: count(selected, r => focusHit(r, r.frames.first.order.bridge.slice(0, 1))),
    noAside: count(selected, r => focusHit(r, r.frames.without.order.bridge.slice(0, 1))),
  };
  const focus = [1, 4, 8].map(n => count(selected, r => focusHit(r, r.orders.after.slice(0, n))));
  focus.push(count(selected, r => r.pages.after.designated));
  const missedAll = list.filter(r => r.bridgeMiss);
  assert.deepEqual(missed, totals.missed);
  assert.deepEqual(focus, totals.focus);
  return {
    total: missedAll.length,
    waiting: selected.map(r => r.id),
    displaced: count(missedAll, r => r.reason === 'displaced'),
    absent: count(missedAll, r => r.reason === 'absent'),
    everLinked: count(missedAll, r => r.linked),
    focus, missed,
  };
}

function quietGate(pairs) {
  const list = pairs.flat();
  const top = (row, step) => row.frames[step].activated.bridge.order[0];
  const twice = (row, step) => {
    const first = top(row, step);
    return first?.prior > 0 && first.now > 0;
  };
  const answered = row => twice(row, 'question');
  const correct = row => answered(row) && row.sources.includes(top(row, 'question').n);
  return {
    chatOffered: count(list, row => !!top(row, 'quiet')),
    chatOfferedWithGate: count(list, row => twice(row, 'quiet')),
    questionOfferedWithGate: count(list, answered),
    questionCorrectWithGate: count(list, correct),
    pairCorrectWithGate: count(pairs, pair => pair.every(correct)),
  };
}

function contrast(pairs) {
  const list = pairs.flat();
  const without = (row, method) => hit(row.frames.without.order[method].slice(0, 1), row.sources);
  const fit = list.filter(row => without(row, 'bm') && without(row, 'bridge'));
  const rawFit = fit.filter(row => without(row, 'raw'));
  const trials = items => items.flatMap(row => [...row.interventions.values()].map(({ order }) => ({
    row, order,
    bm: hit(order.bm.slice(0, 1), row.sources),
    bridge: hit(order.bridge.slice(0, 1), row.sources),
    raw: hit(order.raw.slice(0, 1), row.sources),
  })));
  const bothFit = trials(fit);
  const allFit = trials(rawFit);
  const lost = allFit.filter(r => !r.bridge && !r.raw);
  return {
    combinations: trials(list).length,
    matched: {
      sides: fit.length, trials: bothFit.length, bmLost: count(bothFit, r => !r.bm),
      bridgeLost: count(bothFit, r => !r.bridge),
      affected: new Set(bothFit.filter(r => !r.bridge).map(r => r.row.id)).size,
    },
    matchedWithRaw: {
      sides: rawFit.length, trials: allFit.length, bothLost: lost.length,
      identical: count(lost, r => r.order.bridge[0] === r.order.raw[0]),
      recoveredByBridge: count(allFit, r => r.bridge && !r.raw),
    },
  };
}

function replay() {
  assert.equal(questions.length, 18);
  assert.equal(record.length, questions.length * 2);
  assert.equal(rows.length, 705);
  assert.ok(rows.every(([n, d, u, a, tokens], i) =>
    n === i + 1 && d > 0 && u.length && a.length && Number.isInteger(tokens) && tokens > 0));
  const rank = ranker(rows, preparation.boosts);
  const pairs = questions.map(item => sides.map(side => checkOne(rank, item, side, questions)));
  for (const [a, b] of pairs) assert.deepEqual(a.frames.question.order.last, b.frames.question.order.last);
  const all = aggregate(pairs, () => true);
  const reviewed = aggregate(pairs, r => r.accepted);
  const distinct = new Map();
  for (const row of pairs.flat()) for (const page of Object.values(row.pages)) {
    const key = JSON.stringify([row.lead, row.aside, row.ask, row.answer, page.ids]);
    if (distinct.has(key)) assert.deepEqual(page.votes, distinct.get(key));
    distinct.set(key, page.votes);
  }
  assert.equal(distinct.size, totals.pages);
  assert.deepEqual(all.rankings, totals.rankings.all);
  assert.deepEqual(reviewed.rankings, totals.rankings.reviewed);
  return {
    all, reviewed, pagesReviewed: distinct.size, diagnosis: diagnose(pairs),
    contrast: contrast(pairs), quietGate: quietGate(pairs),
  };
}

function example(id = '甲6', replacement = '乙5') {
  const item = questions.find(q => q.id === id);
  const alternative = questions.find(q => q.id === replacement);
  assert.ok(item && alternative, '可用题号为甲1 至丙6');
  const rank = ranker(rows, preparation.boosts);
  return sides.map(side => {
    const row = checkOne(rank, item, side, item === alternative ? [item] : [item, alternative]);
    const scenarios = [...row.interventions].map(([asideId, { text, candidates, order }]) => ({
      asideId, text, candidates, retained: hit(candidates, row.sources),
      rank: order.bridge.findIndex(n => row.sources.includes(n)) + 1,
      bridge: quote(order.bridge[0]), bm: quote(order.bm[0]),
    }));
    return {
      id: row.id, lead: row.lead, ask: row.ask, answer: row.answer, sources: row.sources.map(quote), scenarios,
      pages: Object.fromEntries(Object.entries(row.pages).map(([method, page]) => [
        method, { ...page, originals: page.ids.map(quote) },
      ])),
    };
  });
}

function main(args) {
  if (args[0] === '--case' && args.length <= 3) {
    for (const row of example(args[1], args[2])) {
      console.log('\n' + row.id + '　' + row.lead + '　末问 ' + row.ask);
      console.log('作者标记', row.answer, ...row.sources.map(quoteLine));
      for (const scene of row.scenarios) {
        console.log('  岔话', scene.text);
        console.log('  岔话后的候选', scene.candidates.join(' '),
          '　指定出处' + (scene.retained ? '仍在候选' : '不在候选'),
          '　末问时' + (scene.rank ? '第 ' + scene.rank + ' 名' : '未进入前八'));
        console.log('  私下联想交付', quoteLine(scene.bridge));
        console.log('  BM25 交付', quoteLine(scene.bm));
      }
      console.log('  原题四种交付页');
      for (const [name, page] of Object.entries(row.pages)) {
        console.log('  ' + name + ' 页', page.tokens + ' token', page.ids.join(' '),
          '　评阅 ' + page.votes.map(v => v.category + '[' + v.refs.join(',') + ']').join(' / '));
      }
    }
    return;
  }
  assert.ok(!args.length, 'node research/opening/replay.cjs [--case [甲6 [乙5]]]');
  console.log(JSON.stringify(replay(), null, 2));
}

function quoteLine(row) {
  return row ? '#' + row[0] + ' ' + row[2] + ' / ' + row[3] : '无交付';
}

if (require.main === module) main(process.argv.slice(2));
module.exports = { replay, example };
