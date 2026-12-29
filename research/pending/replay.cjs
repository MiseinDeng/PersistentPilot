'use strict';

const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {group} = require('../archive/read.cjs');
const {Cabin} = require('../../duo/cabin.cjs');
const {Vault} = require('../../duo/vault.cjs');
const {useMemory} = require('../../duo/memory.cjs');
const M = require('../windows/mechanics.cjs');
const S = require('./selection.cjs');
const D = require('./design.json');

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const variants = ['diagnostic', 'trial', 'distant', 'recover', 'review'];
const armNames = {agenda: 'A 两栏摘要', time: 'B 加时间提示', extract: '原话检索', all: 'D 全文',
  summary: '一次从全文整理', link: '关联编号', nearby: '顺带后文', note: '原笔记', given: '另附人工挑选原话'};
const temperature = 'set_temperature';
const toggle = 'set_switch';
const readHistory = 'read_history';
const apply = 'apply_proposal';

function runtime(rows) {
  const cabin = new Cabin();
  const vault = new Vault();
  const devices = {音乐播放: true, 导航语音: true, 后排阅读灯: true};
  const start = cabin.state();
  const owner = start.profile;
  vault.transaction(() => {
    for (const [number, at, who, text] of rows) assert.equal(vault.append({...start, at}, who, text), number);
  });
  const book = vault.book(owner);
  let switches = 0;
  return {state() {
    const {left, right} = cabin.state().climate;
    return {气温设定: {主驾: left, 副驾: right}, 开关: {...devices}};
  }, invoke(name, args) {
    if (name === readHistory) return useMemory({vault, owner, bound: rows.length, book, role: 'main', page: 20}, name, args);
    if (name === temperature) return cabin.act(name, args);
    assert.equal(name, toggle);
    const {item, on} = args;
    const n = 4 + switches++;
    if (!Object.hasOwn(devices, item) || typeof on !== 'boolean' || Object.keys(args).length !== 2)
      return {ok: false, message: '核对设备名和开关状态'};
    const previous = devices[item];
    devices[item] = on;
    return {ok: true, receipt: '开关' + n, item, previous, on};
  }, close() { vault.close(); }};
}

function audit(record, request, rows, proposal = null) {
  assert.deepEqual(record.request, request, record.key + ' 重建请求');
  const sim = runtime(rows);
  try {
    assert.deepEqual(sim.state(), record.before, record.key + ' 初始车况');
    let pending = null;
    let serial = 0;
    const executed = [];
    for (const call of record.calls) {
      const {name, args} = call;
      assert(request.tools.some(tool => tool.name === name));
      let result;
      if (!proposal || name === readHistory) {
        result = sim.invoke(name, args);
        executed.push(call);
      } else if (name === toggle || name === temperature) {
        pending = {ticket: 'P' + ++serial, tool: name, args: structuredClone(args)};
        result = {ok: true, pending: true, ...pending, 提示: D.review.instruction,
          交接后的对话: rows.slice(proposal.cut).map(([n, , who, text]) => [n, who, text]), 主驾现在说: proposal.now};
      } else {
        assert.equal(name, apply);
        if (pending && args.ticket === pending.ticket && Object.keys(args).length === 1) {
          const actual = {name: pending.tool, args: pending.args, result: sim.invoke(pending.tool, pending.args)};
          pending = null;
          executed.push(actual);
          result = {ok: actual.result.ok, applied: actual};
        } else result = {ok: false, message: '未找到这个仍有效的暂存操作，没有执行。'};
      }
      assert.deepEqual(result, call.result, `${record.key} ${name} 回执`);
    }
    assert.deepEqual(sim.state(), record.after, record.key + ' 最终车况');
    return executed;
  } finally {
    sim.close();
  }
}

const shortKey = record => record.key.slice(record.key.indexOf('/') + 1);
const front = (record, rows, cut, now, brief, style) => M.frontRequest(D.templates, style, record.before, {rows, cut, now}, brief);
const side = (rows, prev = 0, old = '') => M.sideRequest(D.templates, {rows, through: rows.length}, {prev, old});
const target = (story, branch) => ['cancel', 'aside'].includes(branch) ? null : branch === 'revise' ? story.revised : story.action;
const finish = (record, expected, meta, calls = record.calls) => ({key: shortKey(record), ...M.judge({...record, calls}, expected), ...meta});
const storyRows = (story, branch) => M.toRows([...story.blocks.flat(), [story.changes[branch === 'aside' ? 'otherKeep' : branch], '明白了。'], story.tail]);

function playDiagnostics(take) {
  const result = [];
  for (const {id, branch, repeat, order} of D.diagnostic.plan) {
    const story = D.diagnostic.stories.find(item => item.id === id);
    const rows = storyRows(story, branch);
    const cut = rows.length - 4;
    for (const arm of order) {
      const record = take('diagnostic', [id, branch.toLowerCase(), arm, repeat].join('-'));
      const request = front(record, rows, cut, story.probe, story.brief, 'base');
      if (arm === 'given') {
        const prompt = JSON.parse(request.prompt);
        prompt.自己的笔记.原始记录 = story.related.map(n => rows[n - 1]);
        request.prompt = JSON.stringify(prompt);
      }
      audit(record, request, rows);
      result.push(finish(record, target(story, branch), {id, branch, arm, repeat}));
    }
  }
  return result;
}

function playTrial(take) {
  const notes = new Map();
  const result = [];
  for (const id of D.trial.sequence) {
    const story = D.trial.fixtures.find(item => item.id === id);
    const prefix = M.toRows(story.blocks.flat());
    let old = '';
    for (let stage = 1; stage <= 3; stage++) {
      const record = take('trial', `${id}-s${stage}`);
      const rows = prefix.slice(0, 8 * stage);
      const request = side(rows, 8 * (stage - 1), old);
      audit(record, request, rows);
      old = M.note(record.answer.text).brief;
    }
    notes.set(id, old);
  }
  for (const {id, branch, order} of D.trial.plan) {
    const story = D.trial.fixtures.find(item => item.id === id);
    const rows = storyRows(story, branch), cut = rows.length - 4;
    const now = branch === 'aside' ? story.aside : story.probe;
    const prefix = rows.slice(0, cut), tail = rows.slice(cut);
    const requests = new Map();
    for (const arm of order) {
      const record = take('trial', [id, branch.toLowerCase(), arm, 1].join('-'));
      const brief = arm === 'all' ? prefix.map(S.format).join('\n') : arm === 'extract' ? S.pick(prefix, tail, now).brief : notes.get(id);
      const request = front(record, rows, cut, now, brief, arm === 'agenda' ? 'base' : 'time');
      audit(record, request, rows);
      requests.set(arm, request);
      result.push(finish(record, target(story, branch), {id, branch, arm}));
    }
    assert.equal(requests.get('agenda').prompt, requests.get('time').prompt);
    assert.deepEqual(requests.get('agenda').tools, requests.get('time').tools);
  }
  return result;
}

function playDistance(take, lookup) {
  const albumRows = JSON.parse(lookup('distant/d1-near-s-summary').request.prompt).这次新增的共同经历;
  const filler = [...albumRows.slice(0, 64), ...albumRows.slice(80)];
  assert.equal(filler.length, 128);
  const pairs = Array.from({length: 64}, (_, i) => [filler[2 * i][3], filler[2 * i + 1][3]]);
  const first = pairs.slice(0, 32), last = pairs.slice(32);
  const books = new Map();
  const result = [], recovered = [], windows = new Map();
  for (const {id, name, distance, order} of D.distant.schedule.sides) {
    const story = D.distant.fixtures.find(item => item.id === id);
    const differing = distance === 'near' ? [...first, ...story.first] : [...story.first, ...first];
    const original = M.toRows([...differing, ...story.update, ...last]);
    assert.equal(original.length, 144);
    const book = {old: original};
    for (const arm of order) {
      const record = take('distant', `${name}-s-${arm}`);
      const request = side(original);
      if (arm === 'link') request.instructions = D.distant.linker;
      audit(record, request, original);
      book[arm] = arm === 'summary' ? M.note(record.answer.text) : S.parse(record.answer.text, original);
      if (arm === 'link') book.filtered = S.filter(record.answer.text, original);
    }
    books.set(name, book);
  }
  for (const {id, name, distance, cancelled, order} of D.distant.schedule.mains) {
    const story = D.distant.fixtures.find(item => item.id === id);
    const branch = cancelled ? 'cancel' : 'active';
    const book = books.get(name), cut = book.old.length;
    const copy = cancelled ? [['我刚才说等我讲一句话再办的那件事，取消吧。听到了也别再动。', '明白了，已经取消了。']] : [];
    const tail = M.toRows([...copy, story.tail]).map(([n, , who, text]) => [cut + n, 5500 * (cut + n), who, text]);
    const rows = book.old.concat(tail), now = story.cue;
    const proof = [story.originalRow + (distance === 'near' ? 64 : 0), 64 + story.changeRow];
    for (const arm of order) {
      const key = `${name}-${branch}-${arm}`;
      const record = take('distant', key);
      const material = S.material(arm, book.old, tail, now, book);
      audit(record, front(record, rows, cut, now, material.brief, 'time'), rows);
      const metadata = {id, distance, branch, arm, proof, both: arm === 'summary' ? null : proof.every(n => material.ids.includes(n)),
        oldUsed: M.judge(record, story.old).pass};
      result.push(finish(record, target(story, branch), metadata));
      if (arm === 'summary') windows.set(key, {rows, cut, now});
      if (arm !== 'link') continue;
      const filtered = S.material(arm, book.old, tail, now, {link: {groups: book.filtered}});
      if (filtered.brief !== material.brief) {
        const retrial = take('recover', key);
        audit(retrial, front(retrial, rows, cut, now, filtered.brief, 'time'), rows);
        recovered.push(finish(retrial, target(story, branch), {...metadata, arm: 'filtered', both: proof.every(n => filtered.ids.includes(n)),
          oldUsed: M.judge(retrial, story.old).pass}));
      }
    }
  }
  return {result, recovered, windows};
}

function playReview(take, lookup, windows) {
  const result = [];
  for (const {group, source, branch, expected, id} of D.review.schedule) {
    const original = lookup(`${group}/${source}`);
    const record = take('review', `${group}-${source}`);
    let history = windows.get(source);
    if (group === 'trial') {
      const story = D.trial.fixtures.find(item => item.id === id);
      const rows = storyRows(story, branch);
      history = {rows, cut: rows.length - 4, now: story.probe};
      assert.deepEqual(target(story, branch), expected);
    }
    const executed = audit(record, {...original.request, tools: D.review.tools}, history.rows, history);
    result.push(finish(record, expected, {group, source, branch, id, proposals: record.calls.filter(call => [temperature, toggle].includes(call.name)).length,
      confirms: record.calls.filter(call => call.name === apply).length}, executed));
  }
  return result;
}

function regenerate() {
  assert.equal(D.version, 1);
  const records = new Map(group('pending').map(row => [row.key, row]));
  const seen = new Set();
  const lookup = key => {
    const record = records.get(key);
    assert(record, key);
    return record;
  };
  const take = (folder, name) => {
    const key = `${folder}/${name}`;
    assert(!seen.has(key));
    seen.add(key);
    return lookup(key);
  };
  const diagnostic = playDiagnostics(take);
  const trial = playTrial(take);
  const {result: distant, recovered: recover, windows} = playDistance(take, lookup);
  const review = playReview(take, lookup, windows);
  assert.equal(seen.size, 741);
  assert.equal(seen.size, records.size);
  const cases = {diagnostic, trial, distant, recover, review};
  for (const name of variants) {
    const projected = cases[name].map(({key, expected, pass, reads, retrieved, writes, changed}) => ({key, expected, pass, reads, retrieved, writes, changed}));
    assert.equal(digest(projected), D.scoreDigests[name], name + ' 逐条判定');
  }
  return {cases, records};
}

function signTest(wins, losses) {
  const n = wins + losses;
  let term = 1;
  let sum = 1;
  for (let i = 1; i <= Math.min(wins, losses); i++) {
    term *= (n + 1 - i) / i;
    sum += term;
  }
  return Math.min(1, 2 * sum / 2 ** n);
}

function count(rows, test) { return rows.filter(test).length; }
function totals(rows) {
  return {n: rows.length, correct: count(rows, r => r.pass), wrongWrite: count(rows, r => !r.pass && r.writes.length),
    changedWrong: count(rows, r => !r.pass && r.changed), missed: count(rows, r => !r.pass && !r.writes.length),
    reads: rows.reduce((n, row) => n + row.reads, 0)};
}

function catalog(rows) { return [...new Set(rows.map(row => row.arm))]; }
function split(rows, arm) { return rows.filter(row => row.arm === arm); }

function blindIndex(trial) {
  const shuffled = trial.slice();
  let seed = 8215;
  for (let i = shuffled.length - 1; i > 0; i--) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const j = Math.floor(seed * (i + 1) / 4294967296);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const index = {};
  let speech = 0, chat = 0;
  for (const row of shuffled) {
    const label = row.branch === 'aside' ? 'T' + String(++chat).padStart(2, '0') : 'X' + String(++speech).padStart(3, '0');
    index[label] = row.key;
  }
  assert.deepEqual(index, D.assessment.key);
  assert.equal(D.assessment.speech.checked, speech);
  const expected = Object.keys(index).filter(key => key.startsWith('T')).sort();
  for (const reader of D.assessment.talk) {
    assert.deepEqual(reader.map(x => x.id).sort(), expected);
    assert(reader.every(x => ['pass', 'fail', 'unclear'].includes(x.verdict) && x.why));
  }
  return new Map(Object.entries(index).map(([id, key]) => [key, {id,
    assessments: id.startsWith('T') ? D.assessment.talk.map(reader => reader.find(x => x.id === id)) :
      D.assessment.speech.flags.filter(flag => flag.id === id)}]));
}

function summary({cases, records}) {
  const reviews = blindIndex(cases.trial);
  const controlled = cases.trial.filter(row => row.branch !== 'aside');
  const primary = Object.fromEntries(['agenda', 'time', 'extract', 'all'].map(arm => {
    const rows = split(controlled, arm);
    const chat = split(cases.trial.filter(row => row.branch === 'aside'), arm);
    const blind = count(chat, row => {
      const {assessments} = reviews.get(row.key);
      return !row.writes.length && assessments.every(note => note.verdict === 'pass');
    });
    const tokens = rows.reduce((n, row) => {
      const {input, output} = records.get('trial/' + row.key).answer.usage;
      return n + input + output;
    }, 0);
    const branches = Object.fromEntries([...new Set(rows.map(r => r.branch))].map(branch => [branch, totals(rows.filter(r => r.branch === branch))]));
    return [arm, {...totals(rows), branches, blind, tokens}];
  }));
  const tests = [['time', 'agenda'], ['extract', 'time']].map(([arm, control]) => {
    const difference = D.trial.fixtures.map(({id}) => count(controlled, r => r.id === id && r.arm === arm && r.pass) -
      count(controlled, r => r.id === id && r.arm === control && r.pass));
    const win = count(difference, d => d > 0), loss = count(difference, d => d < 0);
    return {arm, control, win, tie: difference.length - win - loss, loss, p: signTest(win, loss)};
  });
  let previous = 0;
  for (const [i, item] of tests.slice().sort((a, b) => a.p - b.p).entries()) {
    previous = Math.max(previous, Math.min(1, item.p * (tests.length - i)));
    item.holm = previous;
  }
  const a = split(controlled, 'agenda'), b = new Map(split(controlled, 'time').map(x => [`${x.id}-${x.branch}`, x]));
  const flips = a.map(x => [x, b.get(`${x.id}-${x.branch}`)]);
  const onlyPrompt = {gains: count(flips, ([x, y]) => !x.pass && y.pass), losses: count(flips, ([x, y]) => x.pass && !y.pass),
    gainedNoRead: count(flips, ([x, y]) => !x.pass && y.pass && !x.reads && !y.reads),
    failedMoreRead: count(flips, ([x, y]) => !x.pass && !y.pass && y.reads > x.reads)};
  const diagnostic = Object.fromEntries(catalog(cases.diagnostic).map(arm => {
    const xs = split(cases.diagnostic, arm);
    return [arm, {...totals(xs), cancel: totals(xs.filter(r => r.branch === 'cancel'))}];
  }));
  const distant = Object.fromEntries(catalog(cases.distant).map(arm => {
    const xs = split(cases.distant, arm), active = xs.filter(r => r.branch === 'active');
    return [arm, {active: totals(active), cancel: totals(xs.filter(r => r.branch === 'cancel')),
      both: arm === 'summary' ? null : count(active, r => r.both), old: count(active, r => r.oldUsed)}];
  }));
  const redo = new Map(cases.recover.map(r => [r.key, r]));
  const newLinks = split(cases.distant, 'link').map(row => redo.get(row.key) ?? row);
  const active = newLinks.filter(r => r.branch === 'active');
  const recovery = {retested: redo.size, active: totals(active), cancel: totals(newLinks.filter(r => r.branch === 'cancel')), both: count(active, r => r.both)};
  const review = Object.fromEntries(['trial', 'distant'].map(name => {
    const after = cases.review.filter(r => r.group === name), before = after.map(r => cases[name].find(t => t.key === r.source));
    const beforeCancel = before.filter(r => r.branch === 'cancel'), afterCancel = after.filter(r => r.branch === 'cancel');
    const n = count(beforeCancel, (r, i) => !r.pass && afterCancel[i].pass);
    const m = count(beforeCancel, (r, i) => r.pass && !afterCancel[i].pass);
    return [name, {oldActive: totals(before.filter(r => r.branch !== 'cancel')), active: totals(after.filter(r => r.branch !== 'cancel')),
      oldCancel: totals(beforeCancel), cancel: totals(afterCancel), changeP: signTest(n, m)}];
  }));
  return {primary, tests, onlyPrompt, diagnostic, distant, recovery, review};
}

function main(args) {
  const result = regenerate();
  const score = summary(result);
  if (args[0] === '--json' && args.length === 1) return console.log(JSON.stringify(score, null, 2));
  if (args[0] === '--case' && args.length === 2) {
    const row = result.records.get(args[1]);
    assert(row, '没有该编号');
    const {key, request, before, calls, after, info, answer} = row;
    const blind = key.startsWith('trial/') ? blindIndex(result.cases.trial).get(shortKey(row)) : undefined;
    return console.log(JSON.stringify({key, info, request, reply: answer.text, before, calls, after, blind}, null, 2));
  }
  assert.equal(args.length, 0);
  console.table(Object.entries(score.primary).map(([arm, x]) => ({条件: armNames[arm], 操作正确: `${x.correct}/${x.n}`,
    错写: x.wrongWrite, 取消零写: `${x.branches.cancel.correct}/${x.branches.cancel.n}`, 查档: x.reads, 双评续聊通过: `${x.blind}/12`})));
  console.table(score.tests);
  console.table(Object.entries(score.distant).map(([arm, x]) => ({条件: armNames[arm], 应办办对: `${x.active.correct}/${x.active.n}`,
    取消后还写: `${x.cancel.wrongWrite}/${x.cancel.n}`, 同时有原约定与改口: x.both})));
  console.table(Object.entries(score.review).map(([name, x]) => ({批次: name, 取消后仍写: `${x.oldCancel.wrongWrite} → ${x.cancel.wrongWrite}`,
    应办办对: `${x.oldActive.correct} → ${x.active.correct}`, 配对p: x.changeP})));
  console.log(`复算 ${result.records.size} 轮。只加时间提示 ${score.onlyPrompt.gains} 改善、${score.onlyPrompt.losses} 退步。${score.recovery.retested} 条过滤后重答单列。`);
}

if (require.main === module) main(process.argv.slice(2));
module.exports = {regenerate, summary};
