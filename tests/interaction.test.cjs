const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
require('../sim/city.js');
const VehicleSim = require('../sim/vehicle.js');
const interactionHistory = require('../sim/interaction.js');

function act(v, command, payload = {}) {
  const result = v.dispatch(command, payload);
  assert.equal(result.ok, true, result.message);
}
const history = v => interactionHistory(v.visibleEvents());
const words = v => history(v).filter(row => row.kind === 'cabin').map(row => row.text);
const sample = {segments: ['第一家松林', '第二家青禾', '第三家东桥'], segmentMs: 1000};

test('the classic script reads only its input and leaves observations intact', () => {
  const isolated = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../sim/interaction.js'), 'utf8'), isolated);
  const v = new VehicleSim();
  act(v, 'utterance', {seat: null, text: '去机场', final: false});
  assert.deepEqual(history(v), []);
  act(v, 'utterance', {seat: null, text: '去车站'});
  const feed = v.visibleEvents();
  const before = structuredClone(feed);
  const rows = interactionHistory(feed);
  assert.deepEqual(feed, before);
  assert.deepEqual(JSON.parse(JSON.stringify(isolated.interactionHistory(feed))), rows);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], {id: feed.find(e => e.name === 'speech.input.final').id,
    kind: 'person', at: 0, seat: null, text: '去车站'});
  rows[0].text = '被外部修改';
  assert.equal(interactionHistory(feed)[0].text, '去车站');
});

test('a phone call interrupts the third option after exactly two complete segments', () => {
  const v = new VehicleSim();
  act(v, 'utterance', {seat: 1, text: '推荐三家餐厅'});
  act(v, 'present', {items: ['restaurant1', 'restaurant2', 'restaurant3']});
  act(v, 'speak', sample);
  assert.deepEqual(words(v), []);
  v.advance(2100);
  act(v, 'call', {action: 'incoming', name: '周予'});
  v.advance(100);
  act(v, 'call', {action: 'answer'});
  v.advance(5600);
  act(v, 'call', {action: 'end'});
  act(v, 'utterance', {seat: 0, text: '刚才最后那家'});
  act(v, 'present', {items: []});
  const rows = history(v);
  assert.deepEqual(rows.map(row => row.kind),
    ['person', 'screen', 'cabin', 'cabin', 'interrupt', 'call', 'call', 'call', 'person', 'screen']);
  assert.deepEqual(rows.map(row => row.at), [0, 0, 1000, 2000, 2100, 2100, 2200, 7800, 7800, 7800]);
  assert.equal(rows[0].seat, 1);
  assert.equal(rows[8].text, '刚才最后那家');
  assert.match(rows[1].text, /3/);
  assert.match(rows[4].text, /来电/);
  assert.match(rows[5].text, /周予/);
  assert.match(rows.at(-1).text, /收起/);
  assert.deepEqual(words(v), sample.segments.slice(0, 2));
  assert.ok(rows.every(row => !row.text.includes('东桥')));
});

test('pause and resume never duplicate a prefix or count a partly played segment', () => {
  const v = new VehicleSim();
  act(v, 'speak', sample);
  v.advance(1432);
  act(v, 'speech', {action: 'pause'});
  v.advance(10000);
  assert.deepEqual(words(v), sample.segments.slice(0, 1));
  assert.equal(history(v).at(-1).kind, 'interrupt');
  assert.match(history(v).at(-1).text, /暂停/);
  act(v, 'speech', {action: 'resume'});
  v.advance(567);
  assert.deepEqual(words(v), sample.segments.slice(0, 1));
  v.advance(1);
  assert.deepEqual(words(v), sample.segments.slice(0, 2));
  v.advance(1000);
  assert.deepEqual(words(v), sample.segments);
  assert.deepEqual(history(v).map(row => row.at), [1000, 1432, 12000, 13000]);
  const feed = v.visibleEvents();
  assert.deepEqual(interactionHistory(feed.concat(feed)), history(v));
  const last = feed.filter(e => e.name === 'speech.output.progress').at(-1);
  assert.deepEqual(interactionHistory([last]).map(r => r.text), [sample.segments.at(-1)]);
  assert.equal(interactionHistory(feed.filter(e => e.name === 'speech.output.completed')).length, 0);
});

test('switching profiles removes former conversations and phone details from the view', () => {
  const v = new VehicleSim();
  act(v, 'utterance', {text: '我的私人行程'});
  act(v, 'speak', sample);
  v.advance(1900);
  act(v, 'call', {action: 'incoming', name: '私人联系人'});
  assert.ok(history(v).length > 0);
  act(v, 'occupant', {seat: 0, person: '苏晴'});
  assert.deepEqual(history(v), []);
  act(v, 'utterance', {text: '去上班'});
  assert.deepEqual(history(v).map(row => row.text), ['去上班']);
  act(v, 'occupant', {seat: 0, person: '林川'});
  assert.deepEqual(history(v), []);
});

test('a cold restart and snapshot replay preserve completed speech without inventing a final interruption', () => {
  const v = new VehicleSim();
  act(v, 'utterance', {text: '开始吧'});
  act(v, 'speak', sample);
  v.advance(1320);
  act(v, 'power', {mode: 'cut'});
  assert.deepEqual(history(v), []);
  v.advance(60000);
  act(v, 'power', {mode: 'on'});
  assert.deepEqual(history(v).map(row => row.text), ['开始吧', '第一家松林']);
  act(v, 'speak', {text: '已经重新启动', segmentMs: 500});
  v.advance(500);
  const restored = new VehicleSim().restore(v.snapshot());
  assert.deepEqual(history(restored), history(v));
  assert.deepEqual(words(restored), ['第一家松林', '已经重新启动']);
});

test('explicitly muted reports, queue entries and incomplete inputs do not become dialogue', () => {
  const v = new VehicleSim();
  act(v, 'media', {action: 'mute', muted: true});
  act(v, 'speak', sample);
  v.advance(1000);
  act(v, 'media', {action: 'mute', muted: false});
  v.advance(1000);
  act(v, 'utterance', {text: '等', final: false});
  assert.deepEqual(words(v), ['第二家青禾']);
  assert.deepEqual(history(v).map(r => r.kind), ['cabin', 'interrupt']);
  act(v, 'utterance', {text: '等一下'});
  assert.deepEqual(history(v).map(r => r.kind), ['cabin', 'interrupt', 'person']);
  assert.equal(history(v).at(-1).text, '等一下');
  act(v, 'speak', {text: '中间静音的句子', segmentMs: 1000});
  v.advance(400);
  act(v, 'media', {action: 'mute', muted: true});
  v.advance(100);
  act(v, 'media', {action: 'mute', muted: false});
  v.advance(500);
  assert.deepEqual(words(v), ['第二家青禾']);
  act(v, 'utterance', {text: '未说完', final: false});
  act(v, 'power', {mode: 'sleep'});
  act(v, 'power', {mode: 'on'});
  assert.equal(v.state.speech.input, null);
  assert.equal(history(v).at(-1).text, '等一下');
});
