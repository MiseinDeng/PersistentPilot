'use strict';

const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
require('../../sim/city.js');
const VehicleSim = require('../../sim/vehicle.js');
const Baseline = require('../early/continuity-at-capture.cjs');
const WorkWindow = require('./work-window.cjs');
const trial = require('./trial.cjs');
const reference = require('./expected.json');

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function regenerate() {
  assert.equal(reference.version, 1);
  let trace;
  const reports = [];
  for (const [name, Bridge] of [['baseline', Baseline], ['working', WorkWindow]]) {
    const report = trial(Bridge, reference.config);
    const {trace: generated, ...scored} = report;
    assert.deepEqual(scored, reference.expectations[name], name + ' 逐日与逐次结果');
    assert.equal(digest(generated), reference.traceDigest, name + ' 动作与最终状态');
    if (trace) assert.deepEqual(generated, trace, '两版模拟车轨迹');
    trace = generated;
    reports.push({name, ...scored});
  }

  // Capture each event at emission, before the bounded vehicle ring can drop it.
  const events = [];
  class Recorder extends VehicleSim {
    _emit(...args) {
      const id = super._emit(...args);
      events.push(structuredClone(this.events.at(-1)));
      return id;
    }
  }
  const car = new Recorder(trace.config);
  for (const {at, type, payload} of trace.actions) {
    car.advance(at - car.state.now);
    assert(car.dispatch(type, payload).ok, type);
  }
  car.advance(trace.state.now - car.state.now);
  assert.deepEqual(car.snapshot(), trace);
  assert.equal(events.length, trace.dropped + trace.events.length);
  assert.deepEqual(events.slice(trace.dropped), trace.events);
  for (const [index, event] of events.entries()) assert.equal(event.id, `e${index + 1}`);
  assert.equal(digest(events), reference.eventsDigest, '包含已被移出显示环的完整事件流');
  return {reports, events, trace};
}

function main(args) {
  const {reports, events, trace} = regenerate();
  if (args[0] === '--events' && args.length === 1) {
    for (const event of events) console.log(JSON.stringify(event));
    return;
  }
  if (args[0] === '--day' && args.length === 2) {
    const day = Number(args[1]);
    assert(Number.isInteger(day) && day >= 1 && day <= 90);
    for (const {name, days, wakeups, exposure, bad} of reports) console.log(JSON.stringify({name, day: days[day - 1],
      wakes: wakeups.filter(item => item.day + 1 === day), exposure: exposure.filter(item => item.day + 1 === day),
      defects: bad.filter(item => item.day + 1 === day)}, null, 2));
    return;
  }
  assert.equal(args.length, 0);
  console.table(reports.map(({name, metrics: m}) => ({版本: name, 仿真日: m.days, 重建次数: m.restarts, 唤醒: m.calls,
    上车提醒: m.boardCalls, 异常: m.defects, 其他人标记: m.exposures, 最后输入字节: m.lastRequestBytes,
    峰值输入字节: m.peakRequestBytes, 最终调度状态字节: m.ledgerBytes})));
  console.log(`重生成两版各 ${trace.actions.length} 次模拟操作。完整事件 ${events.length} 条，其中 ${trace.dropped} 条已退出显示环。`);
}

if (require.main === module) main(process.argv.slice(2));
module.exports = {regenerate};
