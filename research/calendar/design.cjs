'use strict';

const assert = require('node:assert/strict');
const material = require('./material.json');

const dayMs = 86400000;
const weekMs = 7 * dayMs;
const phrases = ['上周', '这周', '下周'];
const modes = ['ticks', 'date', 'week'];
const midnight = date => Date.parse(date + 'T00:00:00Z');
const dateAt = time => new Date(time).toISOString().slice(0, 10);
const weekday = date => new Date(midnight(date)).getUTCDay();
const monday = date => midnight(date) - ((weekday(date) + 6) % 7) * dayMs;
const local = date => date + ' 周' + '日一二三四五六'[weekday(date)];
const ticks = date => midnight(date) - midnight(material.start);

function relative(date, today) {
  const weeks = (monday(date) - monday(today)) / weekMs;
  if (weeks === 0) return '本周';
  if (weeks === -1) return '上周';
  return weeks < 0 ? (-weeks) + '周前' : weeks + '周后';
}

// Use UTC arithmetic on fictional local calendar dates. No wall clock is read.
function ranges(date, today) {
  return Object.fromEntries(phrases.map((phrase, index) => {
    const start = monday(date) + (index - 1) * weekMs;
    const from = dateAt(start);
    const until = dateAt(start + 6 * dayMs);
    const relation = today < from ? '还没到' : today > until ? '已过去' : '今天在内';
    return ['当时说的' + phrase, [from, until, relation]];
  }));
}

function conditions() {
  const first = [{ id: 'unknown', mode: 'none', phrase: '下周', notice: null }];
  const followup = [];
  for (const [i, notice] of material.noticeDates.entries()) {
    const n = i + 1;
    for (const mode of modes) {
      first.push({ id: mode + '-' + n, mode, notice, phrase: '下周' });
    }
    followup.push({
      id: 'extra-' + n, mode: 'calendar', notice, phrase: '下周', baseline: 'week-' + n,
    });
  }
  for (const n of [2, 3]) {
    const notice = material.noticeDates[n - 1];
    followup.push({ id: 'other-week-' + n, mode: 'week', notice, phrase: '这周' });
    followup.push({
      id: 'other-grid-' + n, mode: 'calendar', notice, phrase: '这周', baseline: 'other-week-' + n,
    });
  }
  return { first, followup };
}

function requestFor({ mode, notice, phrase }) {
  const { start, today, clock, instructions, query } = material;
  const rows = material.rows.map((original, index) => {
    const row = original.slice();
    if (phrase === '这周' && index === 1) {
      for (const column of [2, 3]) {
        assert.equal(row[column].split('下周').length, 2);
        row[column] = row[column].replace('下周', '这周');
      }
    }
    if (mode === 'none') return row;
    const date = index === 0 ? start : notice;
    const time = mode === 'ticks' ? { 模拟毫秒: ticks(date) } : { 当地日期: local(date) };
    if (mode === 'week' || mode === 'calendar') time.相对今天 = relative(date, today);
    if (mode === 'calendar') time.日历 = ranges(date, today);
    return [...row, time];
  });
  const prompt = JSON.stringify({
    现在: { 当地日期: local(today), 模拟毫秒: ticks(today), 时刻: clock },
    旧记录: rows,
    主驾: query,
  });
  return { role: 'main', thread: null, tools: [], instructions, prompt };
}

function targetFor({ notice, phrase }) {
  if (notice === null) return null;
  const [from, until, relation] = ranges(notice, material.today)['当时说的' + phrase];
  const gate = relation === '今天在内' ? '北门' : '西门';
  return { from, until, relation, gate };
}

function pairedHistory() {
  const results = material.pair.map(({ notice, history, current }) => {
    assert.equal(history.length, 4);
    assert.deepEqual(current, { at: ticks(material.today), clock: material.clock });
    const projected = [material.start, notice].map((date, index) => {
      const [n, at, speaker, words, boot] = history[index * 2];
      const [answerN, answerAt, answerSpeaker, answer, answerBoot] = history[index * 2 + 1];
      assert.equal(n, index * 2 + 1);
      assert.equal(answerN, n + 1);
      assert.equal(at, ticks(date));
      assert.equal(answerAt, at + 3000);
      assert.equal(speaker, '主驾');
      assert.equal(answerSpeaker, '澜行·已播完');
      assert.equal(answerBoot, boot);
      return [material.rows[index][0], boot, words, answer];
    });
    assert.deepEqual(projected, material.rows);
    const request = requestFor({ mode: 'none', notice, phrase: '下周' });
    assert.deepEqual(JSON.parse(request.prompt).旧记录, projected);
    return { notice, history, current, request, target: targetFor({ notice, phrase: '下周' }) };
  });
  assert.deepEqual(results.map(row => row.notice), ['2026-03-03', '2026-03-10']);
  const [early, late] = results;
  assert.equal(early.request.prompt, late.request.prompt);
  assert.notEqual(early.history[2][1], late.history[2][1]);
  assert.deepEqual(results.map(row => row.target.gate), ['北门', '西门']);
  return results;
}

module.exports = { conditions, pairedHistory, requestFor, targetFor };
