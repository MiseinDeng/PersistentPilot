'use strict';

const City = require('../sim/city.js');
const VehicleSim = require('../sim/vehicle.js');
const createPorts = require('../sim/ports.js');

const DAY = 86_400_000;
const WEEK = 7 * DAY;
const MAX_CLOCK = 3650 * DAY;
const fail = message => ({ok: false, message});
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const validText = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= limit;
const placeName = id => City.get(id)?.name ?? null;
const string = (description, maxLength) => ({type: 'string', description, maxLength});
const placeId = string('地点编号，可通过地点查询获得。home 是家，office 是公司。', 40);

function tool(name, description, properties = {}, required = Object.keys(properties)) {
  return {
    type: 'function', name, description,
    inputSchema: {type: 'object', properties, required, additionalProperties: false},
    deferLoading: false
  };
}

const tools = [
  tool('get_cabin_state', '读取当前模拟车况、当前位置、导航和空调设定。'),
  tool('find_places', '按名称、类别或地址查询模拟地图上的地点，返回地点编号。', {
    query: string('地点名称、类别或地址。', 80)
  }),
  tool('set_destination', '立即改变当前路线并导航到指定地点。仅在主驾委托你现在开始或更改导航时使用。', {id: placeId}),
  tool('set_temperature', '设置模拟空调温度，返回两侧的新设定。', {
    celsius: {type: 'number', description: '摄氏温度，每档 0.5℃。', minimum: 16, maximum: 30, multipleOf: 0.5},
    zone: {type: 'string', description: 'driver 为主驾，passenger 为副驾，both 为两侧。省略时调两侧。',
      enum: ['driver', 'passenger', 'both']}
  }, ['celsius']),
  tool('save_on_arrival', '为主驾登记以后到达指定地点并停妥时自动播报的提醒。地点可任意指定，无需正在导航，不改变路线。返回提醒编号。', {
    place: placeId, text: string('到达时要播报的提醒内容。', 512)
  }),
  tool('read_arrivals', '读取当前主驾的到达提醒、编号和状态。'),
  tool('cancel_arrival', '按编号撤销当前主驾尚未播报的到达提醒。', {
    id: string('来自已登记提醒或提醒列表的编号，例如 r1。', 40)
  })
];

function validate(spec, args) {
  if (!record(args)) return '请提供参数对象';
  const {properties, required} = spec.inputSchema;
  for (const name of required) {
    if (!Object.hasOwn(args, name)) return '缺少参数：' + name;
  }
  for (const name of Object.keys(args)) {
    if (!Object.hasOwn(properties, name)) return '不支持的参数：' + name;
    const value = args[name], property = properties[name];
    if (property.enum && !property.enum.includes(value)) return name + ' 须为 ' + property.enum.join('、');
    if (property.maxLength && !validText(value, property.maxLength)) {
      return name + ' 须为 1 至 ' + property.maxLength + ' 字的文本';
    }
    if (property.type === 'number' && (!Number.isFinite(value) || value < property.minimum ||
      value > property.maximum || !Number.isInteger(value / property.multipleOf))) {
      return name + ' 须为 ' + property.minimum + ' 至 ' + property.maximum + '，每档 ' + property.multipleOf;
    }
  }
  return null;
}

class Cabin {
  #sim;
  #ports;

  constructor(saved) {
    this.#sim = new VehicleSim({city: City, home: City.HOME, dest: City.HOME});
    if (saved !== undefined) this.#sim.restore(saved);
    this.#ports = createPorts(this.#sim);
    const current = this.#ports.read();
    if (!current.available || typeof current.profile !== 'string' || current.gear !== 'P') {
      throw new TypeError('座舱存档须处于开机、主驾在座和驻车状态');
    }
  }

  // These copies contain privileged simulator records. The app owns them.
  snapshot() {
    return this.#sim.snapshot();
  }

  audit() {
    return structuredClone({at: this.#sim.state.now, actions: this.#sim.actions,
      events: this.#sim.events, droppedEvents: this.#sim.droppedEvents});
  }

  state() {
    const {profile, boot, at, clock, location, nav, gear, speed, battery,
      weather, outside, climate, network} = this.#ports.read();
    return {
      profile, boot, at, clock, location, locationName: placeName(location), gear, speed,
      battery: Math.round(battery * 10) / 10, weather, outside, climate, network,
      navigation: {
        destination: nav.destination, destinationName: placeName(nav.destination),
        remainingM: Math.round(nav.remaining), etaS: nav.eta, arrived: nav.arrived
      }
    };
  }

  #reminders() {
    const {profile, reminders} = this.#ports.read();
    return reminders.filter(r => r.person === profile && r.place !== null && r.due === null && r.onBoardDay === undefined);
  }

  #listReminders() {
    // The service can mark a reminder due while parked at the registration
    // place. This adapter waits for a driving arrival before playing it.
    return this.#reminders().map(({id, text, place, status}) => ({
      id, text, place, placeName: placeName(place), status: status === 'due' ? 'pending' : status
    }));
  }

  act(name, args = {}) {
    const spec = tools.find(item => item.name === name);
    if (!spec) return fail('座舱工具不可用');
    const error = validate(spec, args);
    if (error) return fail(error);
    switch (name) {
      case 'get_cabin_state':
        return {ok: true, state: this.state()};
      case 'find_places': {
        const places = this.#ports.places(args.query.trim()).slice(0, 5)
          .map(({id, name, category, address}) => ({id, name, category, address}));
        return {ok: true, places, message: places.length ? '已找到地点' : '没有找到匹配的地点'};
      }
      case 'set_destination':
        return this.#ports.act('navigate', {id: args.id.trim()});
      case 'set_temperature': {
        if (this.#sim.state.now + 350 > MAX_CLOCK) return fail('模拟时钟已接近上限');
        const {celsius, zone = 'both'} = args;
        const targets = {driver: {left: celsius, sync: false}, passenger: {right: celsius, sync: false},
          both: {left: celsius, right: celsius}};
        const result = this.#ports.act('climate', targets[zone]);
        if (!result.ok) return result;
        this.#sim.advance(350);
        const receipt = this.#ports.observe().events.find(e => e.ref === result.ref && e.name === 'host.action.applied');
        return receipt ? {...result, receipt: receipt.id} : fail('调温请求已受理，尚未收到设定回执');
      }
      case 'save_on_arrival':
        return this.#ports.act('remind', {place: args.place.trim(), text: args.text.trim()});
      case 'read_arrivals':
        return {ok: true, reminders: this.#listReminders()};
      case 'cancel_arrival': {
        const id = args.id.trim();
        if (!this.#reminders().some(reminder => reminder.id === id)) return fail('没有可处理的提醒');
        return this.#ports.act('cancelReminder', {id});
      }
    }
  }

  hear(text) {
    if (!validText(text, 2048)) return fail('请输入 1 至 2048 字的模拟主驾发言');
    const result = this.#sim.dispatch('utterance', {seat: 0, text: text.trim()});
    if (!result.ok) return result;
    const {at, profile, speech} = this.#ports.read();
    return {...result, at, profile, input: speech.input};
  }

  speak(text) {
    if (!validText(text, 8192)) return fail('请输入 1 至 8192 字的模拟播报');
    // Work with Unicode code points so slicing cannot split a surrogate pair.
    const segments = [];
    let part = '';
    for (const character of text.trim()) {
      if (part.length + character.length > 512) {
        segments.push(part.trim());
        part = '';
      }
      part += character;
    }
    segments.push(part.trim());
    const clips = segments.filter(Boolean);
    const segmentMs = Math.max(800, ...clips.map(clip => Array.from(clip).length * 170));
    const duration = segmentMs * clips.length;
    if (this.#sim.state.now + duration > MAX_CLOCK) return fail('模拟时钟已接近上限');
    const result = this.#ports.act('speak', {segments: clips, segmentMs});
    if (!result.ok) return result;
    this.#sim.advance(duration);
    const receipt = this.#ports.observe().events.find(e => e.ref === result.ref && e.name === 'speech.output.completed');
    if (!receipt || receipt.data.muted || receipt.data.segment_muted) return fail('未获得有效的模拟播报完成回执');
    return {
      ok: true, message: '模拟播报已完成', completed: true, text: text.trim(), ref: result.ref, at: receipt.seen,
      receipt: {id: receipt.id, completedSegments: receipt.data.completed_segments, evidence: receipt.data.evidence}
    };
  }

  #status(result, fields = {}) {
    const {profile, at, boot, clock} = this.#ports.read();
    return {...result, profile, at, boot, clock, spoken: [], ...fields};
  }

  control(action, args = {}) {
    if (!record(args)) return fail('请提供控制参数对象');
    switch (action) {
      case 'restart': {
        if (Object.keys(args).length) return fail('重启无需参数');
        const off = this.#sim.dispatch('power', {mode: 'off'});
        return this.#status(off.ok ? this.#sim.dispatch('power', {mode: 'on'}) : off);
      }
      case 'advance': {
        const {ms} = args;
        if (Object.keys(args).some(key => key !== 'ms') || !Number.isSafeInteger(ms) || ms < 1 || ms > WEEK) {
          return fail('请输入 ms，每次推进 1 毫秒至 7 天');
        }
        if (this.#sim.state.now + ms > MAX_CLOCK) return fail('模拟时钟已接近上限');
        this.#sim.advance(ms);
        return this.#status({ok: true, message: '模拟时钟已推进'});
      }
      case 'arrive':
        if (Object.keys(args).some(key => key !== 'id') || !validText(args.id, 40)) return fail('请提供地点编号 id');
        return this.#arrive(args.id.trim());
      case 'switch': {
        const profiles = this.#sim.config.people.slice();
        if (Object.keys(args).some(key => key !== 'profile') ||
          (Object.hasOwn(args, 'profile') && !profiles.includes(args.profile))) {
          return {...fail('请选择一个模拟主驾'), profiles};
        }
        const current = this.#ports.read().profile;
        const person = args.profile ?? profiles[(profiles.indexOf(current) + 1) % profiles.length];
        return this.#status(this.#sim.dispatch('occupant', {seat: 0, person}), {profiles});
      }
      default:
        return fail('未知的模拟控制指令');
    }
  }

  #arrive(id) {
    const name = placeName(id);
    if (!name) return fail('找不到这个地点');
    const before = this.#ports.read();
    if (before.location === id && before.gear === 'P') {
      return this.#status({ok: true, message: '车辆已停在' + name}, {place: id, arrived: false});
    }
    if (before.nav.destination !== id || before.nav.arrived) {
      const route = this.#sim.dispatch('navigate', {id, origin: 'touch'});
      if (!route.ok) return this.#status(route);
    }
    const drive = this.#sim.dispatch('drive');
    if (!drive.ok) return this.#status(drive);
    const travelMs = this.#ports.read().nav.eta * 1000;
    if (travelMs > WEEK || this.#sim.state.now + travelMs > MAX_CLOCK) {
      this.#sim.dispatch('park');
      return this.#status(fail('模拟时钟无法推进到这段行程的终点'));
    }
    this.#sim.advance(travelMs);
    const current = this.#ports.read();
    if (current.gear !== 'P' || current.location !== id || !current.nav.arrived) {
      if (current.gear !== 'P') this.#sim.dispatch('park');
      return this.#status(fail('车辆未能抵达' + name));
    }
    const spoken = [], reminders = [];
    for (const reminder of this.#reminders().filter(r => r.place === id && r.status === 'due')) {
      const output = this.speak(reminder.text);
      if (output.ok) spoken.push(reminder.text);
      const ack = output.ok ? this.#ports.act('dismissReminder', {id: reminder.id}) : output;
      reminders.push({id: reminder.id, ok: ack.ok, message: ack.message, ref: ack.ref ?? null,
        receipt: output.receipt ?? null});
    }
    const delivered = reminders.every(reminder => reminder.ok);
    return this.#status({ok: delivered, message: delivered ? '已到达并停妥于' + name : '已停车，部分提醒尚未确认'},
      {place: id, arrived: true, arrivalAt: current.at, spoken, reminders});
  }
}

module.exports = {Cabin, tools};
