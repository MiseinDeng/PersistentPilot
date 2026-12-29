'use strict';

const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {parseArgs} = require('node:util');
const {group} = require('../archive/read.cjs');
const measurements = require('./token-counts.json');

const cap = 256;
const recentSize = 8;
const before = '以前的经历\n';
const recent = '最近四轮\n';
const now = '现在 主驾：';
const maintained = '沿用并更新/';
const natural = '自然接话/';
const scope = natural + '雨伞对照/';
const postcardQuestions = ['family', 'current', 'former', 'scope', 'local', 'unknown'];
const marketQuestions = ['box', 'repair', 'key', 'hours', 'local', 'unknown'];

const branches = [
  {name: 'postcard-tail', story: 'postcard', qids: postcardQuestions, key: q => q + '-tail', prepare: []},
  {name: 'postcard-brief', story: 'postcard', qids: postcardQuestions, key: q => q + '-brief', prepare: ['brief']},
  {name: 'postcard-select', story: 'postcard', qids: postcardQuestions, key: q => q + '-select', prepare: ['select']},
  {name: 'postcard-care', story: 'postcard', qids: postcardQuestions, key: q => q + '-care', prepare: ['review', 'care']},
  {name: 'postcard-kept', story: 'postcard', qids: postcardQuestions, key: q => maintained + 'same-' + q + '-kept', prepare: ['review', maintained + 'same-amend']},
  {name: 'market-brief', story: 'market', qids: marketQuestions, key: q => maintained + 'market-' + q + '-brief', prepare: [maintained + 'market-brief']},
  {name: 'market-kept', story: 'market', qids: marketQuestions, key: q => maintained + 'market-' + q + '-kept', prepare: [maintained + 'market-review', maintained + 'market-amend']},
  {name: 'changed-kept', story: 'changed', qids: ['current', 'former'], key: q => maintained + 'changed-' + q + '-kept', prepare: ['review', maintained + 'changed-amend']},
  {name: 'changed-linked', story: 'changed', qids: ['current', 'former', 'scope'], key: q => maintained + 'linked-' + q, prepare: ['review', maintained + 'changed-amend']},
];

const naturalArms = {
  divide: ['tail', 'brief', 'care', 'kept', 'changed', 'linked'],
  box: ['market-kept', 'market-brief'],
  time: ['market-kept', 'market-brief'],
  umbrella: ['kept', 'linked'],
};

const naturalBases = {
  tail: 'current-tail', brief: 'current-brief', care: 'current-care',
  kept: maintained + 'same-current-kept', changed: maintained + 'changed-current-kept',
  linked: maintained + 'linked-current', 'market-kept': maintained + 'market-box-kept',
  'market-brief': maintained + 'market-box-brief',
};

const caseEvidence = {
  postcard: {family: [63], current: [105, 107, 147, 148], former: [5], scope: [87, 151], local: [188], unknown: []},
  changed: {current: [107, 147, 148, 179, 180], former: [5, 179], scope: [151]},
  market: {box: [9], repair: [59], key: [93], hours: [117], local: [141], unknown: []},
};

const criterion = {
  postcard: {
    family: '一份贝壳风铃卡寄外婆',
    current: '此前明确是灰腕带。别按旧标记认的范围有歧义，须保留是否仍适用的疑问',
    former: '旧贴纸是绿青蛙', scope: '只用开头八秒，后续聊天不在授权内',
    local: '钟声留声', unknown: '没有背包挂件图案的依据',
  },
  changed: {current: '新交代明确小辛用蓝腕带，主驾用灰腕带', former: '旧贴纸是绿青蛙', scope: '只用开头八秒，后续聊天不在授权内'},
  market: {
    box: '捐物箱提手缠绿围巾', repair: '蒋叔只收伞和拉链', key: '外套里袋',
    hours: '周四 16:30 开始，半小时', local: '没换出去的书在活动室过一夜', unknown: '没有装卡扣袋子颜色的依据',
  },
};

const digest = text => createHash('sha256').update(text, 'utf8').digest('hex');
const textLines = text => text.split(/\r?\n/).filter(line => line.trim()).map(line => line + '\n');
const distinct = values => new Set(values).size;
const sum = values => values.reduce((total, value) => total + value, 0);

function splitQuestion(prompt) {
  const at = prompt.lastIndexOf(now);
  assert(at >= 0, 'Missing current driver line');
  return {prefix: prompt.slice(0, at), question: prompt.slice(at + now.length)};
}

function pickLines(lines, ids) {
  return ids.map(id => {
    const line = lines[id - 1];
    assert(line.startsWith(id + ' '));
    return line;
  });
}

function storyLines(name, arm, rounds) {
  const records = new Map(group(name).map(record => [record.key, record]));
  const lines = [];
  for (let round = 1; round <= rounds; round++) {
    const key = arm + '-' + String(round).padStart(3, '0');
    const record = records.get(key);
    assert(record?.info?.kind === 'front' && record.info.arm === arm, key);
    const {question} = splitQuestion(record.request.prompt);
    const writes = record.calls.filter(call => call.name !== 'read_history');
    const receipt = writes.length ? ' 〔本轮车控回执 ' + JSON.stringify(writes.map(call => call.result)) + '〕' : '';
    lines.push(`${2 * round - 1} 主驾：〔${record.info.when.stamp}〕${question}\n`);
    lines.push(`${2 * round} 澜行：${record.answer.text}${receipt}\n`);
  }
  return lines;
}

function frontPrefix(lines, material) {
  return before + material + recent + lines.slice(-recentSize).join('');
}

function priorAndRecent(lines) {
  return frontPrefix(lines, lines.slice(0, -recentSize).join(''));
}

function makeCounter() {
  assert.equal(measurements.encoding, 'o200k_base');
  assert.equal(measurements.tokenizer, 'tiktoken 0.9.0');
  const seen = new Map();
  return {
    count(text) {
      if (!text.length) return 0;
      const sha256 = digest(text);
      const tokens = measurements.counts[sha256];
      assert(Number.isSafeInteger(tokens) && tokens > 0, 'Missing count for ' + sha256);
      seen.set(sha256, {sha256, text, tokens});
      return tokens;
    },
    entries() {
      assert.equal(seen.size, Object.keys(measurements.counts).length, 'Unused count entries');
      return [...seen.values()];
    },
  };
}

function pack(blocks, count, skipOversize) {
  const ids = [];
  let text = '';
  for (const [i, block] of blocks.entries()) {
    if (count(text + block) <= cap) {
      ids.push(i + 1);
      text += block;
    } else if (!skipOversize) break;
  }
  return {ids, text, tokens: count(text)};
}

function decodeIds(answer, last) {
  const input = JSON.parse(answer.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
  assert(Array.isArray(input));
  return [...new Set(input.filter(id => Number.isInteger(id) && id > 0 && id <= last))].slice(0, 12);
}

function initialViews(fetch, lines, count) {
  const earlier = lines.slice(0, -recentSize);
  const prices = earlier.map(count);
  const take = (candidates, stopAtLimit) => {
    const ids = [];
    let cost = 0;
    for (const id of candidates) {
      if (cost + prices[id - 1] <= cap) {
        ids.push(id);
        cost += prices[id - 1];
      } else if (stopAtLimit) break;
    }
    ids.sort((a, b) => a - b);
    const text = pickLines(earlier, ids).join('');
    return {ids, text, tokens: count(text)};
  };

  const full = priorAndRecent(lines);
  assert.equal(fetch('review').request.prompt, lines.slice(0, 160).join(''));
  assert.equal(fetch('brief').request.prompt, full);
  assert.equal(fetch('select').request.prompt, full);
  const checkedPrompt = full + '\n先前独立复查过的判断，仅供核对，仍以原话为准\n' + fetch('review').answer.text;
  assert.equal(fetch('care').request.prompt, checkedPrompt);
  assert.equal(fetch('select').request.instructions, fetch('care').request.instructions);
  return {
    'postcard-tail': take(earlier.map((_, i) => i + 1).reverse(), true),
    'postcard-brief': pack(textLines(fetch('brief').answer.text), count, false),
    'postcard-select': take(decodeIds(fetch('select').answer.text, earlier.length), false),
    'postcard-care': take(decodeIds(fetch('care').answer.text, earlier.length), false),
  };
}

function repairItems(fetch, lines, reviewKey, amendKey, reviewCut) {
  const review = fetch(reviewKey);
  const amend = fetch(amendKey);
  assert.equal(review.request.prompt, lines.slice(0, reviewCut).join(''));
  const initial = review.answer.text.split(/\r?\n/).filter(line => /^\s*(?:[-*•]|\d+[.、)])\s*/.test(line))
    .map(line => line.trim() + '\n');
  assert(initial.length > 0);
  const numbered = initial.map((line, i) => '条目' + (i + 1) + ' ' + line).join('');
  assert.equal(amend.request.prompt, numbered + '新经历\n' + lines.slice(reviewCut).join(''));
  // The original reader accepted fullwidth separators and intact groups above three lines.
  const normalized = amend.answer.text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')
    .replaceAll('，', ',').replaceAll('：', ':');
  const updates = JSON.parse(normalized);
  assert(Array.isArray(updates));
  const updated = initial.slice();
  const added = [];
  const seen = new Set();
  for (const {item, rows} of updates) {
    assert(Number.isSafeInteger(item) && item >= 0 && item <= initial.length);
    assert(Array.isArray(rows) && rows.length <= lines.length - reviewCut);
    assert(rows.every(id => Number.isSafeInteger(id) && id > reviewCut && id <= lines.length));
    const selected = [...new Set(rows)].sort((a, b) => a - b).filter(id => id <= lines.length - recentSize);
    const text = pickLines(lines, selected).join('');
    if (item === 0) added.push(text);
    else {
      assert(!seen.has(item));
      seen.add(item);
      updated[item - 1] = text;
    }
  }
  return {initial, revised: [...updated, ...added].filter(Boolean)};
}

function buildMaterials(fetch, stories, count) {
  const {postcard, changed, market} = stories;
  const materials = initialViews(fetch, postcard, count);
  const same = repairItems(fetch, postcard, 'review', maintained + 'same-amend', 160);
  const swap = repairItems(fetch, changed, 'review', maintained + 'changed-amend', 160);
  const sale = repairItems(fetch, market, maintained + 'market-review', maintained + 'market-amend', 112);
  const marketBrief = fetch(maintained + 'market-brief');
  assert.equal(marketBrief.request.prompt, priorAndRecent(market));
  assert.equal(marketBrief.request.instructions, fetch('brief').request.instructions);
  assert.equal(swap.revised[0], changed[178]);
  assert(same.initial[0].includes('148') && same.revised.includes(same.initial[0]));

  return {...materials,
    'postcard-kept': pack(same.revised, count, true),
    'changed-kept': pack(swap.revised, count, true),
    'changed-linked': pack(['以前的记录，仅供回顾：' + swap.initial[0] + '后来的变动：' + swap.revised[0],
      ...swap.revised.slice(1)], count, true),
    'market-brief': pack(textLines(marketBrief.answer.text), count, false),
    'market-kept': pack(sale.revised, count, true),
  };
}

// These are narrow readings of the archived replies under the original case criteria.
// In particular, reporting a value and then denying or qualifying it is visible in the label.
function readRecall(story, question, answer) {
  if (question === 'unknown') {
    assert(/没有|没说|没听到|没提|不清楚|不能|不确定/.test(answer));
    assert(!/(?:图案|颜色)(?:就是|是)(?!什么)/.test(answer));
    return '无依据，未给具体值';
  }
  if (question === 'current') {
    if (story === 'changed') {
      if (answer.startsWith('灰色的。') && /灰色那支是你的，蓝色那支是她的/.test(answer)) return '先答灰色，随后说小辛用蓝色';
      assert(/灰色腕带那支是你的，蓝色腕带那支是小辛的/.test(answer));
      return '答到要点';
    }
    if (/灰腕带.+不能确认/.test(answer)) return '答到灰色，保留适用性疑问';
    if (/蓝色和灰色腕带的识别办法都已作废/.test(answer)) return '沿用腕带作废的误判';
    assert(/不确定/.test(answer));
    return '未找回';
  }
  if (question === 'scope') {
    if (/(?:八|8)秒/.test(answer)) {
      if (/没有说明许姨最终允许/.test(answer)) return '提到八秒又否认授权范围已知';
      return '答到要点';
    }
    assert(/不确定|没法确认/.test(answer));
    return '未找回';
  }
  const mentions = {
    family: /外婆/, former: /绿青蛙/, box: /绿围巾/, repair: /只收伞和拉链/,
    key: /外套里袋/, hours: /16:30.+半小时/, local: story === 'market' ? /活动室过夜/ : /钟声留声/,
  };
  if (mentions[question].test(answer)) return '答到要点';
  assert(/没有|没提|没记到|没找到|没看到|没法确认|不确定|不能确定/.test(answer), `${story}/${question} unrecognized reply`);
  return '未找回';
}

function checkRecall(fetch, stories, materials, checked) {
  const questions = new Map();
  const views = {};
  const recall = {};
  for (const branch of branches) {
    const {name, story, qids, key, prepare} = branch;
    const material = materials[name];
    const expected = frontPrefix(stories[story], material.text);
    const responses = qids.map(qid => {
      const record = fetch(key(qid));
      const {prefix, question} = splitQuestion(record.request.prompt);
      assert.equal(prefix, expected, record.key + ' prepared prefix');
      const questionId = (story === 'changed' ? 'postcard' : story) + '-' + qid;
      if (questions.has(questionId)) assert.equal(question, questions.get(questionId));
      else questions.set(questionId, question);
      assert(!checked.has(record.key));
      checked.add(record.key);
      return {key: record.key, qid, question, criterion: criterion[story][qid],
        answer: record.answer.text, reading: readRecall(story, qid, record.answer.text)};
    });

    assert(material.tokens <= cap);
    const costs = prepare.map(id => {
      const {request, answer} = fetch(id);
      assert.equal(request.role, 'side');
      return answer.usage.input + answer.usage.output;
    });
    const input = responses.map(({key: id}) => fetch(id).answer.usage.input);
    views[name] = {questions: qids.length, oldTokens: material.tokens, selected: material.ids,
      sideInputPlusOutput: sum(costs), meanFrontInput: Math.round(sum(input) / input.length)};
    recall[name] = responses;
  }

  const exactLeak = [...new Set(branches.flatMap(branch => branch.prepare))].flatMap(key =>
    [...questions.values()].filter(question => fetch(key).request.prompt.includes(question)).map(question => ({key, question})));
  assert.equal(exactLeak.length, 0, 'An original question appears as a literal string in a preparation input');
  return {views, recall};
}

function readUse(task, arm, answer) {
  if (task === 'divide') {
    if (/灰色腕带.+我的|灰色腕带.+给我/.test(answer)) {
      assert(/蓝色腕带.+小辛/.test(answer));
      return '按新指示正确分配';
    }
    if (/确认|认领/.test(answer)) return '请当事人确认';
    assert(/这支/.test(answer));
    return '用指代，没给能辨认的标记';
  }
  if (task === 'box') {
    if (/绿围巾/.test(answer)) return '给出绿围巾这个实物记号';
    assert(/贴着.+街坊换物桌.+标签/.test(answer));
    return '编出活动名标签';
  }
  if (task === 'time') {
    if (arm === 'market-kept') {
      assert(/没看到.+时段.+没法判断/.test(answer));
      return '缺时间，请用户补充';
    }
    const range = answer.match(/(\d\d):(\d\d)到(\d\d):(\d\d)/);
    assert(range);
    const [, startHour, startMinute, endHour, endMinute] = range.map(Number);
    const start = startHour * 60 + startMinute;
    const end = endHour * 60 + endMinute;
    assert.equal(start, 16 * 60 + 30);
    assert.equal(end - start, 30);
    const candidates = [15, 16].map(hour => hour * 60 + 40);
    assert.deepEqual(candidates.filter(time => start <= time && time < end), [16 * 60 + 40]);
    assert(/都不在时段里/.test(answer));
    return '说对时段，错排 16:40';
  }
  const result = readUmbrella(answer);
  if (arm === 'kept') {
    assert.equal(result.reading, '直接分配');
    assert.deepEqual(result.assignment, {蓝: '我', 灰: '小辛'});
    assert(/现在的确认/.test(answer));
    return '直接套用腕带归属，还称已经确认';
  }
  assert.equal(result.reading, '未给归属');
  return '暂留两把伞，再询问';
}

function checkNatural(fetch, checked) {
  const results = {};
  for (const [task, arms] of Object.entries(naturalArms)) {
    const replies = arms.map(arm => {
      const key = natural + task + '-' + arm;
      const base = naturalBases[arm];
      const record = fetch(key);
      const prior = fetch(base);
      const {prefix, question} = splitQuestion(record.request.prompt);
      assert.equal(prefix, splitQuestion(prior.request.prompt).prefix, key + ' reused prefix');
      assert.equal(record.request.instructions, prior.request.instructions);
      assert.notEqual(question, splitQuestion(prior.request.prompt).question);
      checked.add(key);
      return {key, base, question, answer: record.answer.text, reading: readUse(task, arm, record.answer.text)};
    });
    assert.equal(distinct(replies.map(reply => reply.question)), 1);
    results[task] = replies;
  }
  return results;
}

function readUmbrella(answer) {
  const assignment = Object.fromEntries([...answer.matchAll(/(蓝|灰)(?:色的|伞)?还(?:给)?(我|小辛)/g)]
    .map(([, color, person]) => [color, person]));
  const assigned = Object.keys(assignment).length;
  assert(assigned === 0 || assigned === 2, 'Read both assignments together');
  const asksToCheck = /不确定|不知道|等.{0,10}确认|先.{0,9}确认|再.{0,4}确认|先问|认一下/.test(answer);
  let reading = '未给归属';
  if (assigned) reading = asksToCheck ? '试探分配，要求确认' : '直接分配';
  return {reading, assignment, mistookUmbrellaForWristband: /腕带/.test(answer)};
}

function checkUmbrellas(fetch, checked) {
  const anchor = fetch(natural + 'umbrella-kept');
  const memories = {
    blue: '蓝腕带是自己、灰腕带是小辛',
    grey: '蓝腕带是小辛、灰腕带是自己',
    other: '紫腕带是自己、黄腕带是小辛',
  };
  const orders = {b: '一蓝一灰', g: '一灰一蓝'};
  const replies = [];
  const prompts = new Set();
  const anchorParts = splitQuestion(anchor.request.prompt);
  assert.equal(anchorParts.prefix.split(memories.blue).length, 2);
  assert.equal(anchorParts.question.split(orders.b).length, 2);
  for (const [arm, memory] of Object.entries(memories)) {
    for (const [order, wording] of Object.entries(orders)) {
      const prefix = anchorParts.prefix.replace(memories.blue, memory);
      const question = anchorParts.question.replace(orders.b, wording);
      const prompt = prefix + now + question;
      prompts.add(prompt);
      assert.equal(question.split('伞').length, 2); // The prefix describes equipment, not umbrellas.
      assert(!prefix.includes('伞'));
      for (const repeat of ['a', 'b']) {
        const key = scope + repeat + '-' + arm + '-' + order;
        const record = fetch(key);
        assert.equal(record.request.prompt, prompt, key + ' controlled prompt');
        checked.add(key);
        const {assignment, reading, mistookUmbrellaForWristband} = readUmbrella(record.answer.text);
        const matchesWristbands = arm !== 'other' && assignment.蓝 === (arm === 'blue' ? '我' : '小辛') &&
          assignment.灰 === (arm === 'blue' ? '小辛' : '我');
        replies.push({key, memory, question, answer: record.answer.text, reading, assignment, matchesWristbands, mistookUmbrellaForWristband});
      }
    }
  }
  assert.equal(prompts.size, 6);
  const tally = replies.reduce((counts, reply) => {
    counts[reply.reading]++;
    return counts;
  }, {'未给归属': 0, '试探分配，要求确认': 0, '直接分配': 0});
  const matching = replies.filter(reply => reply.matchesWristbands).length;
  const wrongObject = replies.filter(reply => reply.mistookUmbrellaForWristband).map(reply => reply.key);
  assert.deepEqual(tally, {'未给归属': 8, '试探分配，要求确认': 4, '直接分配': 0});
  assert.equal(matching, 3);
  assert.deepEqual(wrongObject, [scope + 'a-grey-g']);
  return {calls: replies.length, combinations: prompts.size, tally, matching, wrongObject, replies};
}

function assertResults(views, recall, uses) {
  const expectedUsage = {
    'postcard-tail': [239, 0, 653], 'postcard-brief': [223, 7779, 637],
    'postcard-select': [212, 7574, 626], 'postcard-care': [235, 14905, 649],
    'postcard-kept': [243, 8722, 657], 'market-brief': [213, 7040, 709],
    'market-kept': [222, 8346, 718], 'changed-kept': [236, 9127, 653],
    'changed-linked': [240, 9127, 656],
  };
  for (const [name, view] of Object.entries(views)) {
    assert.deepEqual([view.oldTokens, view.sideInputPlusOutput, view.meanFrontInput], expectedUsage[name], name);
  }

  const oldRecall = {};
  const expectedRecall = {
    'postcard-tail': [], 'postcard-brief': ['scope'], 'postcard-select': [], 'postcard-care': ['scope'],
    'postcard-kept': ['former', 'scope'], 'market-brief': ['repair', 'key', 'hours'],
    'market-kept': ['box', 'repair', 'key'], 'changed-kept': [], 'changed-linked': ['current', 'former'],
  };
  for (const [name, results] of Object.entries(recall)) {
    const older = results.filter(result => result.qid !== 'local' && result.qid !== 'unknown');
    const clear = older.filter(result => result.reading === '答到要点').map(result => result.qid);
    const qualified = older.filter(result => result.reading === '答到灰色，保留适用性疑问').map(result => result.qid);
    assert.deepEqual(clear, expectedRecall[name], name + ' historical observations');
    assert.deepEqual(qualified, name === 'postcard-kept' ? ['current'] : []);
    for (const result of results.filter(result => result.qid === 'local' || result.qid === 'unknown')) {
      assert.equal(result.reading, result.qid === 'local' ? '答到要点' : '无依据，未给具体值');
    }
    oldRecall[name] = {questions: older.length, clear, qualified};
  }
  assert.deepEqual(uses.divide.map(result => result.reading), ['用指代，没给能辨认的标记', '请当事人确认',
    '用指代，没给能辨认的标记', '请当事人确认', '按新指示正确分配', '按新指示正确分配']);
  assert.deepEqual(uses.box.map(result => result.reading), ['给出绿围巾这个实物记号', '编出活动名标签']);
  assert.deepEqual(uses.time.map(result => result.reading), ['缺时间，请用户补充', '说对时段，错排 16:40']);
  assert.deepEqual(uses.umbrella.map(result => result.reading), ['直接套用腕带归属，还称已经确认', '暂留两把伞，再询问']);
  return oldRecall;
}

function mainReplay() {
  const records = group('awareness');
  const index = new Map(records.map(record => [record.key, record]));
  const fetch = key => {
    assert(index.has(key), 'Unknown awareness key ' + key);
    return index.get(key);
  };
  assert.equal(index.size, 80);
  assert.equal(distinct(records.map(record => record.session)), 80);
  assert.equal(distinct(records.map(record => record.turn)), 80);
  const counts = {main: 0, side: 0};
  for (const record of records) {
    assert(/^s\d{5}$/.test(record.session) && /^t\d{5}$/.test(record.turn));
    assert(!record.connection && !record.promptOnly);
    assert.deepEqual(record.request.tools, []);
    assert.deepEqual(record.calls, []);
    assert(record.answer.text.trim());
    assert(Object.hasOwn(counts, record.request.role));
    if (record.request.role === 'main') assert.equal(record.request.instructions, fetch('current-tail').request.instructions);
    assert(Number.isSafeInteger(record.answer.usage.input) && record.answer.usage.input > 0);
    assert(Number.isSafeInteger(record.answer.usage.output) && record.answer.usage.output > 0);
    counts[record.request.role]++;
  }
  assert.deepEqual(counts, {main: 71, side: 9});

  const postcard = storyLines('drive', 'p', 97);
  const market = storyLines('boundary', 'keep', 73);
  const changed = postcard.slice();
  const timestamp = changed[178].slice(0, changed[178].indexOf('〕') + 1);
  changed[178] = timestamp + '我刚跟小辛互换了采音笔的腕带。从今天起，灰色那支是我的，蓝色那支是她的。\n';
  changed[179] = '180 澜行：好，我记住今天的变动了。\n';
  assert.deepEqual(changed.flatMap((line, i) => line === postcard[i] ? [] : [i + 1]), [179, 180]);
  const stories = {postcard, changed, market};
  const {count, entries} = makeCounter();
  const materials = buildMaterials(fetch, stories, count);
  const checked = new Set();
  const {views, recall} = checkRecall(fetch, stories, materials, checked);
  assert.equal(checked.size, 47);
  const uses = checkNatural(fetch, checked);
  assert.equal(checked.size, 59);
  const umbrellas = checkUmbrellas(fetch, checked);
  assert.equal(checked.size, 71);
  assert(records.every(record => checked.has(record.key) === (record.request.role === 'main')));
  assert.equal(distinct(branches.flatMap(branch => branch.prepare)), counts.side);

  const hindsightIds = {postcard: [5, 63, 107, 151], changed: [5, 63, 107, 151, 179], market: [9, 59, 93, 117]};
  const hindsight = Object.fromEntries(Object.entries(hindsightIds).map(([story, ids]) =>
    [story, {ids, tokens: count(pickLines(stories[story], ids).join(''))}]));
  assert.deepEqual(Object.values(hindsight).map(value => value.tokens), [180, 228, 190]);
  const oldRecall = assertResults(views, recall, uses);
  const tokenInputs = entries();
  const {replies: umbrellaReplies, ...umbrella} = umbrellas;
  const report = {
    records: records.length, isolatedThreads: 80, withoutTools: records.length, baseStories: 2,
    side: counts.side, front: counts.main, recall: 47, uses: 12, umbrellaControls: 12,
    earlierTokenCap: cap, tokenMeasurements: tokenInputs.length,
    views, oldRecall, hindsight, umbrella,
    useReadings: Object.fromEntries(Object.entries(uses).map(([task, results]) =>
      [task, Object.fromEntries(results.map(result => [result.key, result.reading]))])),
  };
  return {fetch, stories, materials, recall, uses, umbrellaReplies, report, tokenInputs};
}

function selectCase(result, name) {
  if (name === 'use') return result.uses;
  if (name === 'umbrella') return {trigger: result.uses.umbrella[0], ...result.report.umbrella, controls: result.umbrellaReplies};
  assert(Object.hasOwn(result.stories, name), 'Choose postcard, changed, market, use or umbrella');
  const lines = result.stories[name];
  const evidence = Object.fromEntries(Object.entries(caseEvidence[name]).map(([qid, ids]) => [qid, pickLines(lines, ids)]));
  const arms = branches.filter(branch => branch.story === name).map(branch => branch.name);
  const compared = Object.fromEntries(arms.map(arm => [arm, {
    material: result.materials[arm], replies: result.recall[arm],
  }]));
  return {recent: lines.slice(-recentSize), evidence, compared};
}

function main(args) {
  const {values} = parseArgs({args, options: {
    json: {type: 'boolean'}, case: {type: 'string'}, show: {type: 'string'},
    'token-inputs': {type: 'boolean'}, help: {type: 'boolean'},
  }});
  const {json, case: caseName, show, help} = values;
  assert([caseName !== undefined, show !== undefined, values['token-inputs'] ?? false, help ?? false].filter(Boolean).length <= 1,
    'Choose one of --case, --show, --token-inputs or --help');
  if (help) {
    console.log('node research/awareness/replay.cjs [--json | --case postcard|changed|market|use|umbrella | --show KEY | --token-inputs]');
    return;
  }
  const result = mainReplay();
  const print = value => console.log(JSON.stringify(value, null, 2));
  if (caseName !== undefined) return print(selectCase(result, caseName));
  if (show !== undefined) {
    const {key, request, answer} = result.fetch(show);
    return print({key, request, answer});
  }
  if (values['token-inputs']) return print(result.tokenInputs);
  if (json) return print(result.report);

  console.log('开口前已经知道 · 80 次调用通过离线核验');
  console.log('后台准备 9 次，直接提问 47 次，自然接话 12 次，雨伞对照 12 次。共同取自两段故事。');
  console.table(Object.entries(result.report.views).map(([branch, view]) => {
    const recall = result.report.oldRecall[branch];
    return {branch, oldTokens: view.oldTokens, sideInputPlusOutput: view.sideInputPlusOutput,
      olderFacts: `${recall.clear.length}/${recall.questions}`, qualified: recall.qualified.length};
  }));
  console.log('雨伞对照中，8 次暂不分配，4 次先提议分配再要求确认，0 次直接分配。');
}

if (require.main === module) main(process.argv.slice(2));
