const assert = require('node:assert/strict');
const test = require('node:test');
const {pick, withoutStep} = require('./index.cjs');

test('finds supporting text through an anchor and restores event order', () => {
  const old = Object.freeze([
    Object.freeze([11, null, '馆员', '栖鹭款的批号是甲十七。']),
    Object.freeze([26, null, '记录员', '青花瓷的落款写着栖鹭款。']),
    Object.freeze([29, null, '馆员', '青花名录放进盒子。']),
    Object.freeze([33, null, '馆员', '栖鹭正在湖边觅食。']),
  ]);
  const tail = Object.freeze([Object.freeze([36, null, '馆员', '先整理青花名录。'])]);
  const now = '青花瓷';
  const expected = {
    brief: '#11 馆员 栖鹭款的批号是甲十七。\n#26 记录员 青花瓷的落款写着栖鹭款。',
    ids: [11, 26],
    anchor: 26,
    support: 11,
  };
  const budget = Array.from(expected.brief).length;
  assert.deepEqual(pick(old, tail, now, budget), expected);
  assert.deepEqual(pick(old, tail, now, budget), expected);
  assert.deepEqual(withoutStep(old, tail, now, budget), {
    brief: '#26 记录员 青花瓷的落款写着栖鹭款。\n#29 馆员 青花名录放进盒子。',
    ids: [26, 29],
    anchor: 26,
    support: null,
  });
});

test('counts Unicode code points and skips lines that exceed the budget', () => {
  const fitting = [4, null, '😀', '𠀀棋桌。'];
  const oversized = [6, null, '员', '𠀀棋' + '。'.repeat(300)];
  const brief = '#4 😀 𠀀棋桌。';
  const budget = Array.from(brief).length;

  assert.deepEqual(pick([fitting, oversized], [], '𠀀棋', budget), {
    brief, ids: [4], anchor: 4, support: null,
  });
  assert.deepEqual(pick([fitting], [], '𠀀棋', budget - 1), {
    brief: '', ids: [], anchor: null, support: null,
  });
  assert.deepEqual(pick([fitting, oversized], [], '𠀀棋'), {
    brief, ids: [4], anchor: 4, support: null,
  });
});

test('uses tail similarity when the current utterance provides no anchor', () => {
  const old = [[1, null, '甲', '春山。'], [2, null, '乙', '松林。']];
  const tail = [[3, null, '乙', '春山。']];
  assert.deepEqual(pick(old, tail, '？', 8), {
    brief: '#1 甲 春山。', ids: [1], anchor: null, support: null,
  });
});
