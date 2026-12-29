/* Standalone cockpit lab. No wall clock, DOM, physical devices, network or model. */
(function (root) {
  'use strict';
  const DAY = 86400000;
  const START = (8 * 60 + 26) * 60000;
  const calendarDay = ms => Math.floor((START + ms) / DAY) + 1;
  const WEEK = 7 * DAY;
  const EVENT_LIMIT = 8000;
  const PEOPLE = ['林川', '苏晴', '陈宇', '许宁'];
  const TRACKS = [180, 160, 144, 192, 150];
  const ZONES = ['主驾', '副驾', '左后排', '右后排'];
  const clone = x => JSON.parse(JSON.stringify(x));
  const finite = Number.isFinite;
  const positive = x => finite(x) && x > 0;
  const isSeat = x => Number.isInteger(x) && x >= 0 && x < 4;
  const between = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const clean = (x, len = 60) => typeof x === 'string' ? x.trim().slice(0, len) : '';
  const pad = n => String(n).padStart(2, '0');
  const round = (x, step = 10) => Math.round(x * step) / step;
  const ok = (message, data) => data === undefined ? {ok: true, message} : {ok: true, message, data};
  const fail = message => ({ok: false, message});
  const allowedOff = new Set(['power', 'occupant', 'door', 'belt', 'weather', 'network', 'charge']);
  const actionNames = {
    navigate: 'nav.route.start', addStop: 'nav.route.add_stop', removeStop: 'nav.route.remove_stop',
    endRoute: 'nav.route.end', estimate: 'nav.route.estimate_detour', climate: 'car.comfort.set_temperature',
    present: 'ui.surface.show', speak: 'speech.output.speak', remind: 'time.reminder.schedule',
    cancelReminder: 'time.reminder.cancel', dismissReminder: 'host.action.dispatch',
    media: 'host.action.dispatch', call: 'phone.calls.simulate_call', speech: 'speech.output.cancel',
    favorite: 'host.action.dispatch', lookup: 'nav.places.search'
  };
  const blankSpeech = () => ({
    input: null, status: 'idle', segments: [], completed: 0, id: null, progress: 0, generation: 0
  });
  const blankNav = rev => ({
    rev, destination: null, stops: [], route: null, distance: 0, total: 0, remaining: 0,
    eta: 0, arrived: false, estimate: null, pending: null
  });
  const idleCall = () => ({status: 'idle', name: '', startedAt: 0});
  const zone = (seat, key) => ({seat, input_zone: key || ['front_left','front_right','rear_left','rear_right'][seat] || 'unknown'});

  // A trapezoidal speed profile with a triangular fallback for short links. Distances
  // are evaluated at absolute timestamps, never integrated from UI frames.
  function driveProfile(start, m, duration, initial) {
    const a = 2.0, b = 2.7;
    const v0 = Math.min(initial, Math.sqrt(2 * b * m));
    const desired = between(m / Math.max(duration, 1), 5.5, 20);
    const maxPeak = Math.sqrt((2 * a * b * m + b * v0 * v0) / (a + b));
    const peak = Math.min(Math.max(desired, v0), maxPeak);
    const t1 = Math.max(0, (peak - v0) / a);
    const t3 = peak / b;
    const d1 = (v0 + peak) * t1 / 2;
    const t2 = Math.max(0, (m - d1 - peak * t3 / 2) / peak);
    return {start, m, a, b, v0, peak, t1, t2, t3, d1, end: start + Math.ceil((t1 + t2 + t3) * 1000)};
  }
  function motionAt(p, at) {
    const t = Math.max(0, (at - p.start) / 1000);
    if (at >= p.end) return {m: p.m, v: 0};
    if (t < p.t1) return {m: p.v0 * t + p.a * t * t / 2, v: p.v0 + p.a * t};
    if (t <= p.t1 + p.t2) return {m: p.d1 + p.peak * (t - p.t1), v: p.peak};
    const left = Math.max(0, p.t1 + p.t2 + p.t3 - t);
    return {m: p.m - p.b * left * left / 2, v: p.b * left};
  }
  function crossesAt(p, distance) {
    let lo = p.start, hi = p.end;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (motionAt(p, mid).m < distance) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  class VehicleSim {
    constructor(options = {}) {
      this.city = options.city || root.City;
      if (!this.city) throw new TypeError('请先加载 sim/city.js');
      const tracks = (options.tracks || TRACKS).map(v => typeof v === 'object' && v ? v.duration : v);
      if (!tracks.length || tracks.some(d => !finite(d) || d < 1 || d > 86400)) {
        throw new TypeError('曲目时长须在 1 至 86400 秒之间');
      }
      const people = [...new Set((options.people || PEOPLE).map(x => clean(x, 32)).filter(Boolean))];
      if (!people.length) throw new TypeError('至少需要一位可选的模拟乘员');
      this.config = {tracks: tracks.slice(), people, home: options.home || this.city.HOME, dest: options.dest || this.city.DEFAULT_DEST};
      this._reset();
    }

    _reset() {
      const {tracks, people, home, dest} = this.config;
      const place = this.city.get(home);
      if (!place || !this.city.get(dest)) throw new TypeError('无效的初始地点');
      this.events = [];
      this.actions = [];
      this._queue = [];
      this._meta = {
        seq: 0, task: 0, profileRev: 1, motion: null, climate: null, play: null, voice: null,
        speechSeq: 0, inputSeq: 0, partials: {}, reminderSeq: 0, resumeCall: false, resumeWake: false,
        lastCut: false, climateReceipts: [], lostReceipts: [], recheck: new Set(), dropped: 0
      };
      this.state = {
        now: 0, power: 'on', boot: 1, network: true, weather: '晴', outside: 24, battery: 82,
        range: Math.round(82 * 4.8), gear: 'P', speed: 0, odometer: 0, profile: people[0],
        people: people.slice(), location: home, position: {x: place.x, y: place.y, road: '', bearing: 0},
        seats: ZONES.map((_, i) => ({person: i ? null : people[0], belt: !i, door: false})),
        climate: {on: true, sync: false, left: 22, right: 22, actualLeft: 26, actualRight: 26, fan: 3},
        media: {index: 0, playing: false, position: 0, duration: tracks[0], volume: 48, muted: false},
        call: idleCall(), speech: blankSpeech(), screen: {items: [], rev: 0, display: 'center'},
        nav: blankNav(0), reminders: []
      };
      this._emit('os.lifecycle.ready', '模拟座舱已就绪', {reason: 'initial'});
      this._emit('os.user.profile_changed', people[0] + ' 已在主驾', {profile: people[0], grant_rev: 1}, {personal: true});
      this._thermalAnchor();
      if (home !== dest) this._plan(dest, [], 'initial');
    }

    clock(ms = this.state.now, seconds = false) {
      const t = Math.floor((START + ms) / 1000);
      return pad(Math.floor(t / 3600) % 24) + ':' + pad(Math.floor(t / 60) % 60) + (seconds ? ':' + pad(t % 60) : '');
    }

    _emit(name, message, data = {}, o = {}) {
      const s = this.state, meta = this._meta;
      // A sleeping head unit cannot receive the intervening sensor trace.
      // Log it for the experiment only and query current values when powered up.
      const unavailable = s.power !== 'on' && name !== 'hw.power.vehicle_changed';
      const kind = o.kind || (unavailable ? 'lab' : 'obs');
      const event = {id: 'e' + (++meta.seq), boot: s.boot, at: o.at ?? s.now, seen: s.now, kind, name, data: clone(data), message};
      if (o.ref) event.ref = o.ref;
      if (o.personal) event.scope = meta.profileRev;
      if (this.events.length >= EVENT_LIMIT) {
        this.events.splice(0, 500);
        meta.dropped += 500;
      }
      this.events.push(event);
      return event.id;
    }

    get droppedEvents() { return this._meta.dropped; }

    // UI traces include injected events, calls and privileged audit data. Observers
    // must not replay this.events directly into a model.
    visibleEvents() {
      if (this.state.power !== 'on') return [];
      return clone(this.events.filter(e => e.kind === 'obs' && (e.scope === undefined || e.scope === this._meta.profileRev)));
    }

    _schedule(type, at, data = {}) {
      const item = {type, at: Math.max(this.state.now, Math.round(at)), seq: ++this._meta.task, data};
      this._queue.push(item);
      this._queue.sort((a, b) => a.at - b.at || a.seq - b.seq);
    }
    _clear(...types) { this._queue = this._queue.filter(job => !types.includes(job.type)); }

    // The clock advances through event boundaries, even when the caller skips a day.
    advance(ms) {
      if (!finite(ms) || ms < 0 || ms > WEEK || !Number.isSafeInteger(this.state.now + Math.round(ms))) {
        throw new RangeError('每次推进须在 0 毫秒至 7 天之间');
      }
      const end = this.state.now + Math.round(ms);
      while (this._queue.length && this._queue[0].at <= end) {
        const job = this._queue.shift();
        this._at(job.at);
        this._fire(job.type, job.data);
      }
      this._at(end);
      return this.state;
    }

    _at(now) {
      const s = this.state, m = this._meta;
      const elapsed = now > s.now;
      s.now = now;
      if (m.motion) {
        const p = m.motion, move = motionAt(p, now);
        const distance = Math.min(p.m, Math.max(0, move.m));
        s.nav.distance = Math.min(s.nav.total, p.startM + distance);
        s.nav.remaining = Math.max(0, s.nav.total - s.nav.distance);
        s.nav.eta = Math.max(0, Math.ceil((p.end - now) / 1000));
        s.position = this.city.at(s.nav.route, s.nav.distance);
        s.speed = round(move.v * 3.6);
        s.odometer = p.odometer + distance;
        s.battery = Math.max(0, p.battery - distance / 4800);
        s.range = Math.round(s.battery * 4.8);
        if (distance > 0.01) s.location = null;
      }
      if (m.play) s.media.position = Math.min(s.media.duration, (now - m.play.start) / 1000);
      if (m.voice && s.speech.status === 'speaking') {
        if (elapsed && (s.media.muted || s.media.volume === 0)) m.voice.segmentMuted = true;
        s.speech.progress = Math.min(1, (now - m.voice.start) / m.voice.total);
      }
      if (m.climate) {
        const c = m.climate;
        const k = Math.exp(-(now - c.at) / c.tau);
        s.climate.actualLeft = round(c.targetL + (c.left - c.targetL) * k, 100);
        s.climate.actualRight = round(c.targetR + (c.right - c.targetR) * k, 100);
      }
    }

    _fire(type, data) {
      const s = this.state;
      switch (type) {
        case 'arrive': return this._arrive();
        case 'empty': this._park('电量不足，已停车'); return;
        case 'waypoint':
          s.nav.stops = s.nav.stops.filter(id => id !== data.id);
          this._emit('nav.route.arrived', '经过途经点 · ' + this._place(data.id), {place: data.id, waypoint: true}, {personal: true});
          this._checkReminders(data.id);
          return;
        case 'position':
          if (!this._meta.motion) return;
          this._emit('hw.position.fix', '行驶中 · ' + Math.round(s.nav.remaining) + ' 米后到达',
            {...s.position, speed_mps: round(s.speed / 3.6, 100), remaining_m: Math.round(s.nav.remaining)}, {personal: true});
          if (s.now + 15000 < this._meta.motion.end) this._schedule('position', s.now + 15000);
          return;
        case 'estimate': return this._deliverEstimate(data);
        case 'places':
          this._emit('nav.places.results','地点查询返回 · '+data.query+' · '+data.ids.map(id=>this._place(id)).join('、'),
            {query:data.query,ids:data.ids},{at:data.at,ref:data.ref,personal:true});
          return;
        case 'song': return this._songEnded();
        case 'ring': if (s.call.status === 'ringing') this._endCall('未接来电'); return;
        case 'voice': return this._voiceStep();
        case 'reminder': return this._checkReminders(s.location);
        case 'receipt': return this._climateReceipt(data);
        case 'thermal':
          this._emit('car.comfort.actual_changed', '舱温变化 · ' + round(s.climate.actualLeft) + '° / ' + round(s.climate.actualRight) + '°',
            {left_c: s.climate.actualLeft, right_c: s.climate.actualRight});
          return;
      }
    }

    dispatch(type, payload = {}) {
      if (typeof type !== 'string' || !payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return fail('指令格式无效');
      }
      let p;
      try { p = clone(payload); } catch (_) { return fail('指令必须能保存为 JSON'); }
      if (!p || typeof p !== 'object' || Array.isArray(p)) return fail('指令格式无效');
      const a = Object.hasOwn(actionNames, type) ? actionNames[type] : null;
      const s = this.state;
      this.actions.push({at: s.now, type, payload: p});
      let op = a || 'lab.world.inject';
      if (type === 'speech' && ['resume', 'pause', 'cancel'].includes(p.action)) op = 'speech.output.' + p.action;
      if (type === 'media' && ['play','pause','seek'].includes(p.action)) op = 'media.player.' + p.action;
      if (type === 'media' && p.action === 'volume') op = 'os.sound.set_volume';
      if (type === 'power' && p.mode === 'cut') op = 'lab.fault.power_cut';
      const ref = this._emit(op, a ? '请求 · ' + op : '模拟输入 · ' + type, {type, ...p}, {kind: a ? 'call' : 'lab'});
      const result = s.power !== 'on' && !allowedOff.has(type) ? fail('请先启动车机') : this._command(type, p, ref);
      if (result.ok && s.power !== 'on' && type !== 'power') {
        this._meta.recheck.add(['occupant', 'door', 'belt'].includes(type) ? 'seats' : type);
      }
      if (!result.ok) this._emit('host.action.rejected', result.message, {type}, {ref, personal: true});
      // A caller may annotate the result. Queued receipts must keep the original values.
      return {...clone(result), ref};
    }

    _command(type, p, ref) {
      const s = this.state;
      switch (type) {
        case 'power': return this._power(p.mode);
        case 'network':
          if (typeof p.online !== 'boolean') return fail('请指定网络状态');
          s.network = p.online;
          this._emit('os.network.availability', p.online ? '网络已连接' : '网络已断开，本地服务可用', {online: p.online});
          return ok(p.online ? '网络已连接' : '已模拟断网');
        case 'weather': {
          if (p.outside !== undefined && (!finite(p.outside) || p.outside < -50 || p.outside > 60)) return fail('室外温度超出范围');
          if (p.weather !== undefined && !clean(p.weather)) return fail('天气类型无效');
          if (p.weather !== undefined) s.weather = clean(p.weather, 20);
          if (p.outside !== undefined) s.outside = p.outside;
          this._thermalAnchor();
          this._emit('hw.environment.ambient', s.weather + ' · 室外 ' + s.outside + '°', {weather: s.weather, outside_c: s.outside});
          return ok('已更新天气');
        }
        case 'charge':
          if (s.gear !== 'P' || !finite(p.percent) || p.percent < 0 || p.percent > 100) return fail('停车后可调整电量至 0–100%');
          s.battery = p.percent;
          s.range = Math.round(s.battery * 4.8);
          this._emit('hw.energy.level', '电量 ' + s.battery + '%', {percent: s.battery});
          return ok('电量已更新');
        case 'occupant': case 'door': case 'belt': return this._seat(type, p);
        case 'lookup': {
          const query = clean(p.query,80), delay = p.delay ?? 1200, limit = p.limit ?? 5;
          if (!query || !Number.isInteger(limit) || limit < 1 || limit > 25 ||
            !Number.isInteger(delay) || delay < 0 || delay > DAY) return fail('地点检索参数无效');
          const ids = this.city.search(query).slice(0,limit).map(v=>v.id);
          this._schedule('places',s.now + delay,{query,ids,ref,at:s.now});
          return ok('正在查找地点',{ref});
        }
        case 'traffic': {
          const n=s.nav;
          if (!n.route || n.arrived || !this._known(p.id) || p.id===n.destination ||
            !Number.isInteger(p.extra) || p.extra<0 || p.extra>86400) return fail('请指定当前路线、有效途经点和绕行秒数');
          // A laboratory input changes the detour service, never its public answer
          // until an actual request. The route itself has not changed.
          (this._meta.traffic ||= new Map()).set(p.id,p.extra);
          n.trafficRev=(n.trafficRev||0)+1;
          n.pending=null;
          for (const e of [n.estimate,n.lastEstimate]) if(e)e.stale=true;
          this._emit('nav.route.traffic_changed','当前路线的交通信息已更新',
            {route_rev:n.rev,traffic_rev:n.trafficRev},{personal:true});
          return ok('交通信息已更新');
        }
        case 'navigate': case 'addStop': case 'removeStop': case 'endRoute': case 'estimate':
          return this._navigation(type, p, ref);
        case 'drive': return this._drive();
        case 'park': return s.gear === 'P' ? ok('已经停车') : this._park('已停车，保留当前路线');
        case 'climate': return this._climate(p, ref);
        case 'media': return this._media(p, ref);
        case 'call': return this._call(p, ref);
        case 'speak': case 'speech': case 'utterance': return this._speech(type, p, ref);
        case 'present': return this._present(p, ref);
        case 'favorite': {
          if (!s.profile) return fail('请先选择主驾');
          if (!this._known(p.id) || typeof p.saved !== 'boolean') return fail('请选择有效的地点和收藏状态');
          const list = s.favorites ||= [];
          const index = list.findIndex(item => item.person === s.profile && item.id === p.id);
          if (p.saved && index < 0) list.push({person:s.profile,id:p.id});
          if (!p.saved && index >= 0) list.splice(index,1);
          const message = (p.saved ? '已收藏' : '已取消收藏') + ' · ' + this._place(p.id);
          this._emit('host.action.applied',message,{operation:'favorite',id:p.id,saved:p.saved},{ref,personal:true});
          return ok(message);
        }
        case 'remind': case 'dismissReminder': case 'cancelReminder': return this._reminder(type, p, ref);
        default: return fail('没有这个模拟操作');
      }
    }

    _place(id) { return this.city.get(id)?.name || id; }
    _known(id) { return typeof id === 'string' && this.city.get(id)?.id === id; }

    _seat(type, p) {
      const s = this.state;
      if (!isSeat(p.seat)) return fail('座位无效');
      const z = ZONES[p.seat], seat = s.seats[p.seat];
      if (type === 'door') {
        if (typeof p.open !== 'boolean') return fail('请指定车门状态');
        if (p.open && s.gear !== 'P') return fail('请停车后开门');
        seat.door = p.open;
        this._emit('hw.cabin.door_changed', z + '车门已' + (p.open ? '打开' : '关闭'), {seat: p.seat, open: p.open});
        return ok(z + (p.open ? '已开门' : '已关门'));
      }
      if (type === 'belt') {
        if (!seat.person) return fail(z + '无人入座');
        if (typeof p.fastened !== 'boolean') return fail('请指定安全带状态');
        if (!p.fastened && s.gear !== 'P') return fail('请停车后解开安全带');
        seat.belt = p.fastened;
        this._emit('hw.cabin.belt_changed', z + (seat.belt ? '已系安全带' : '已解开安全带'), {seat: p.seat, fastened: seat.belt});
        return ok(z + (seat.belt ? '已系好' : '已解开'));
      }
      if (s.gear !== 'P') return fail('请先停车再更换乘员');
      const name = p.person === null ? null : clean(p.person, 32);
      if (name === '') return fail('乘员姓名无效');
      if (seat.person === name) return ok('乘员没有变化');
      if (name && !s.people.includes(name)) s.people.push(name);
      const before = s.profile;
      const origin = name ? s.seats.findIndex(item => item.person === name) : -1;
      // A seat is a channel, not a stable speaker identity. Do not revise a former
      // rider's unfinished utterance with words from a new occupant of that seat.
      for (const seatIndex of [p.seat, origin]) {
        if (seatIndex < 0) continue;
        const partial = this._meta.partials[seatIndex];
        if (partial) {
          this._emit('speech.input.speech_ended', '换座时结束未定稿发言',
            {segment: partial.id, reason: 'occupancy_changed', ...zone(seatIndex)}, {personal: true});
          delete this._meta.partials[seatIndex];
        }
        if (s.speech.input?.seat === seatIndex) s.speech.input = null;
      }
      // Selecting someone already on board swaps the seats, rather than duplicating a person.
      if (origin >= 0) {
        s.seats[origin].person = seat.person;
        s.seats[origin].belt = Boolean(seat.person);
        this._emit('hw.cabin.occupancy_changed', ZONES[origin] + (seat.person ? '已换座' : '已空出'),
          {seat: origin, occupied: Boolean(seat.person), belt: Boolean(seat.person)});
      }
      seat.person = name;
      seat.belt = Boolean(name);
      this._emit('hw.cabin.occupancy_changed', z + (name ? '已入座' : '已离座'), {seat: p.seat, occupied: Boolean(name), belt: Boolean(name)});
      if (before !== s.seats[0].person) this._switchDriver(s.seats[0].person);
      this._checkReminders(s.location);
      return ok(z + (name ? ' · ' + name : '已离座'));
    }

    _switchDriver(person) {
      const s = this.state, m = this._meta;
      this._haltAudio();
      this._clear('estimate','places');
      this._resetNav();
      s.profile = person;
      m.boardedAt = person ? s.now : null;
      m.profileRev++;
      if (s.power !== 'on') m.recheck.add('profile');
      s.screen = {items: [], rev: s.screen.rev + 1, display: 'center'};
      s.speech = blankSpeech();
      s.media.index = 0;
      s.media.duration = this.config.tracks[0];
      s.media.position = 0;
      this._emit('os.user.profile_changed', person ? '主驾账号 · ' + person : '主驾已离座，账号锁定',
        {profile: person, grant_rev: m.profileRev}, {personal: true});
    }

    _readOnWake() {
      const s = this.state, m = this._meta, dirty = m.recheck;
      const read = (name, message, data, personal = false) =>
        this._emit(name, '恢复后重读 · ' + message, {...data, source: 'snapshot'}, {personal});
      if (dirty.has('profile')) read('os.user.profile_changed', s.profile || '账号锁定',
        {profile: s.profile, grant_rev: m.profileRev}, true);
      if (dirty.has('seats')) s.seats.forEach((z, seat) => {
        read('hw.cabin.occupancy_changed', ZONES[seat] + (z.person ? '有人' : '空座'),
          {seat, occupied: Boolean(z.person), belt: z.belt, door: z.door});
      });
      if (dirty.has('network')) read('os.network.availability', s.network ? '网络已连接' : '网络已断开', {online: s.network});
      if (dirty.has('weather')) read('hw.environment.ambient', s.weather + ' · ' + s.outside + '°',
        {weather: s.weather, outside_c: s.outside});
      if (dirty.has('charge')) read('hw.energy.level', '电量 ' + s.battery + '%', {percent: s.battery});
      if (dirty.has('motion')) {
        read('hw.motion.gear', '当前 P 挡', {gear: s.gear, odometer_m: Math.round(s.odometer)});
        read('os.policy.restriction_changed', '驻车模式', {driving: false});
      }
      dirty.clear();
    }

    _power(mode) {
      const s = this.state, m = this._meta;
      if (!['on','off','sleep','cut'].includes(mode)) return fail('电源模式无效');
      if (mode === s.power) return ok('电源状态没有变化');
      if (mode === 'sleep' && s.power === 'off') return fail('请先启动车机');
      if (mode !== 'on' && s.gear !== 'P' && mode !== 'cut') return fail('请停车后再切换电源');
      if (mode === 'on') {
        const waking = s.power === 'sleep';
        s.power = 'on';
        if (!waking) s.boot++;
        const reason = waking ? 'wake' : m.lastCut ? 'power_loss' : 'cold_boot';
        m.lastCut = false;
        this._emit(waking ? 'hw.power.resumed' : 'hw.power.booted', waking ? '车机已唤醒' : '车机已启动', {boot: s.boot});
        this._emit('os.lifecycle.ready', '本地服务就绪', {reason, profile: s.profile}, {personal: true});
        this._readOnWake();
        if (m.lostReceipts.length) {
          for (const lost of m.lostReceipts) {
            if (lost.profileRev === m.profileRev) {
              this._emit('host.action.unknown', '先前调温回执缺失，已重新读取设定', {key: lost.key}, {ref: lost.ref, personal: true});
            }
          }
          m.lostReceipts = [];
          this._emit('car.comfort.target_changed', '当前设定 · ' + s.climate.left + '° / ' + s.climate.right + '°',
            {left_c: s.climate.left, right_c: s.climate.right, source: 'snapshot'});
          this._emit('car.comfort.actual_changed', '当前舱温 · ' + round(s.climate.actualLeft) + '° / ' + round(s.climate.actualRight) + '°',
            {left_c: s.climate.actualLeft, right_c: s.climate.actualRight, source: 'snapshot'});
        }
        this._thermalAnchor();
        if (waking && m.resumeWake) this._play('唤醒后继续播放');
        m.resumeWake = false;
        this._checkReminders(s.location);
        return ok(waking ? '车机已唤醒' : '车机已启动');
      }
      const asleep = mode === 'sleep', cut = mode === 'cut';
      if (s.gear === 'D') {
        this._park('模拟掉电，车辆停止', true);
        m.recheck.add('motion');
      }
      const resume = asleep && (s.media.playing || m.resumeCall);
      if (!cut) this._emit('os.lifecycle.quiesce', asleep ? '准备休眠' : '准备关机', {mode});
      this._haltAudio(cut);
      this._clear('estimate', 'thermal', 'receipt','places');
      s.nav.pending = null;
      if (s.nav.estimate) s.nav.estimate.stale = true;
      m.resumeWake = resume;
      m.lastCut = cut;
      if (!asleep) {
        s.climate.on = false;
        s.speech = blankSpeech();
        s.screen = {items: [], rev: s.screen.rev + 1, display: 'center'};
      }
      m.lostReceipts.push(...m.climateReceipts);
      m.climateReceipts = [];
      s.power = asleep ? 'sleep' : 'off';
      this._thermalAnchor();
      const msg = asleep ? '车机休眠' : cut ? '模拟突然掉电' : '已关闭电源';
      this._emit(cut ? 'lab.fault.injected' : 'hw.power.vehicle_changed', msg, {mode}, {kind: cut ? 'lab' : 'obs'});
      return ok(msg);
    }

    _resetNav() {
      this._clear('position','arrive','empty','waypoint');
      this._meta.traffic = null;
      this._meta.motion = null;
      this.state.nav = blankNav(this.state.nav.rev + 1);
    }

    _navigation(type, p, ref) {
      const s = this.state, n = s.nav;
      if (p.rev !== undefined && p.rev !== n.rev) return fail('路线已变更，请重新核对');
      if (type === 'endRoute') {
        if (s.gear === 'D') this._park('自动行驶已结束');
        this._resetNav();
        this._emit('nav.route.changed', '已结束导航', {destination: null, route_rev: s.nav.rev}, {ref, personal: true});
        return ok('导航已结束');
      }
      if (!this._known(p.id)) return fail('找不到这个地点');
      if (type === 'navigate') return this._plan(p.id, [], p.origin || 'touch', ref);
      if (!n.route || n.arrived) return fail('请先选择目的地');
      if (p.id === n.destination) return fail('这个地点已经是目的地');
      const has = n.stops.includes(p.id);
      if (type === 'removeStop') {
        if (!has) return fail('路线中没有这个途经点');
        return this._plan(n.destination, n.stops.filter(id => id !== p.id), p.origin || 'touch', ref);
      }
      if (has) return fail('途经点已在当前路线中');
      if (p.id === s.location) return fail('当前已在这里');
      if (n.stops.length >= 6) return fail('途经点最多六个');
      const via = [...n.stops, p.id];
      if (type === 'addStop') return this._plan(n.destination, via, p.origin || 'touch', ref);
      const delay = p.delay ?? 1400;
      if (!finite(delay) || delay < 0 || delay > DAY) return fail('延迟须在 0 至 24 小时内');
      if (!s.network) return fail('网络不可用，无法查询实时绕行时间');
      let detour;
      try {
        const base = this.city.route(s.position, n.destination, n.stops);
        const modified = this.city.route(s.position, n.destination, via);
        detour = this._meta.traffic?.get(p.id) ?? Math.max(0, Math.round(modified.durationS - base.durationS));
      } catch (_) { return fail('当前无法计算这条路线'); }
      if (!finite(detour)) return fail('没有可用的绕行估时');
      n.pending = ref;
      const request = {place: p.id, rev: n.rev, extra: detour, at: s.now, ref};
      if (Math.round(delay) === 0) this._deliverEstimate(request);
      else this._schedule('estimate', s.now + delay, request);
      return ok(Math.round(delay) === 0 ? '已返回估时' : '正在计算绕行时间', {ref});
    }

    _deliverEstimate(request) {
      const n = this.state.nav;
      const stale = request.rev !== n.rev || n.arrived || n.pending !== request.ref;
      if (n.pending === request.ref) n.pending = null;
      const o = {at: request.at, ref: request.ref, personal: true};
      if (!this.state.network) {
        this._emit('host.action.failed', '绕行估时未送达 · 已断网', {reason: 'offline'}, o);
        return;
      }
      const estimate = {...request, stale};
      // A late result must never hide the valid result of a newer request.
      if (!stale || !n.estimate || n.estimate.stale) n.estimate = estimate;
      n.lastEstimate = estimate;
      this._emit('nav.route.estimate',
        (stale ? '迟到估时已失效 · ' : '绕行估时 · ') + this._place(request.place) + ' +' + Math.ceil(request.extra / 60) + ' 分钟',
        {place: request.place, extra_s: request.extra, route_rev: request.rev, stale}, o);
    }

    _plan(dest, stops, origin, ref) {
      const s = this.state;
      let route;
      try { route = this.city.route(s.position, dest, stops); }
      catch (_) { return fail('路线无法到达'); }
      if (!route || !positive(route.distanceM) || !finite(route.durationS)) return fail('你已经在目的地附近');
      const moving = s.gear === 'D';
      this._resetNav();
      const n = s.nav;
      Object.assign(n, {destination: dest, stops: stops.slice(), route, total: route.distanceM,
        remaining: route.distanceM, eta: Math.ceil(route.durationS)});
      s.position = this.city.at(route, 0);
      this._emit('nav.route.changed', '路线更新 · ' + this._place(dest) + (stops.length ? ' · 途经 ' + stops.length + ' 站' : ''),
        {destination: dest, stops, route_rev: n.rev, distance_m: n.total, origin}, {ref, personal: true});
      if (moving) this._startMotion();
      return ok('导航至' + this._place(dest), {rev: n.rev});
    }

    _drive() {
      const s = this.state;
      if (s.gear === 'D') return ok('正在行驶');
      if (!s.seats[0].person) return fail('请先安排主驾入座');
      if (s.seats.some(x => x.door)) return fail('请先关闭所有车门');
      if (s.seats.some(x => x.person && !x.belt)) return fail('请让所有乘员系好安全带');
      if (!s.nav.route || s.nav.arrived || s.nav.remaining <= 0) return fail('请先选择新的目的地');
      if (s.battery <= 0) return fail('电量不足，请先模拟充电');
      this._startMotion();
      this._emit('hw.motion.gear', '已挂 D 挡 · 开始行驶', {gear: 'D'});
      this._emit('os.policy.restriction_changed', '行驶模式', {driving: true});
      return ok('开始行驶');
    }

    _startMotion() {
      const s = this.state, n = s.nav;
      s.gear = 'D';
      const p = driveProfile(s.now, n.remaining, n.route.durationS * n.remaining / n.total, s.speed / 3.6);
      Object.assign(p, {startM: n.distance, odometer: s.odometer, battery: s.battery});
      this._meta.motion = p;
      // A near-by reroute can cap initial speed. Commit the cap now so that taking
      // a snapshot before another UI frame is equivalent to advance(0).
      s.speed = round(p.v0 * 3.6);
      n.eta = Math.ceil((p.end - s.now) / 1000);
      for (const w of n.route.stops || []) {
        if (n.stops.includes(w.id) && w.m > n.distance && w.m < n.total) {
          this._schedule('waypoint', crossesAt(p, w.m - n.distance), {id: w.id});
        }
      }
      if (n.remaining > 4800 * s.battery) this._schedule('empty', crossesAt(p, 4800 * s.battery));
      this._schedule('arrive', p.end);
      if (p.end > s.now + 15000) this._schedule('position', s.now + 15000);
    }

    _park(message, quiet = false) {
      const s = this.state;
      this._clear('position','arrive','empty','waypoint');
      this._meta.motion = null;
      s.gear = 'P';
      s.speed = 0;
      if (s.nav.route) s.nav.eta = Math.ceil(s.nav.route.durationS * s.nav.remaining / s.nav.total);
      if (!quiet) {
        this._emit('hw.motion.gear', message, {gear: 'P', odometer_m: Math.round(s.odometer)});
        this._emit('os.policy.restriction_changed', '驻车模式', {driving: false});
      }
      return ok(message);
    }

    _arrive() {
      const s = this.state, n = s.nav;
      n.arrived = true;
      n.stops = [];
      n.distance = n.total;
      n.remaining = 0;
      n.eta = 0;
      if (n.estimate) n.estimate.stale = true;
      s.location = n.destination;
      this._park('车辆已自动停稳');
      this._emit('nav.route.arrived', '已到达 · ' + this._place(s.location), {place: s.location, route_rev: n.rev}, {personal: true});
      this._checkReminders(s.location);
    }

    _thermalAnchor() {
      const s = this.state, c = s.climate;
      const active = s.power === 'on' && c.on;
      this._clear('thermal');
      this._meta.climate = {
        at: s.now, left: c.actualLeft, right: c.actualRight, tau: active ? 225000 / c.fan : 720000,
        targetL: active ? c.left : s.outside, targetR: active ? c.right : s.outside
      };
      if (s.power !== 'on') return;
      for (const seconds of [15,45,90,180,360,720]) this._schedule('thermal', s.now + seconds * 1000);
    }

    _climate(p, ref) {
      const s = this.state, c = s.climate;
      for (const k of ['left','right']) {
        if (p[k] !== undefined && (!finite(p[k]) || p[k] < 16 || p[k] > 30 || !Number.isInteger(p[k] * 2))) {
          return fail('温度须为 16 至 30℃，每档 0.5℃');
        }
      }
      if (p.fan !== undefined && (!Number.isInteger(p.fan) || p.fan < 1 || p.fan > 7)) return fail('风量范围为 1–7 挡');
      if (['sync','on'].some(k => p[k] !== undefined && typeof p[k] !== 'boolean')) return fail('请指定开关状态');
      if (p.sync !== undefined) c.sync = p.sync;
      if (p.on !== undefined) c.on = p.on;
      else if (p.left !== undefined || p.right !== undefined || p.fan !== undefined) c.on = true;
      if (p.fan !== undefined) c.fan = p.fan;
      if (p.left !== undefined) c.left = p.left;
      if (p.right !== undefined) c.right = p.right;
      if (c.sync) c.left = c.right = p.left ?? p.right ?? c.left;
      this._thermalAnchor();
      const info = {left_c: c.left, right_c: c.right, fan: c.fan, sync: c.sync, on: c.on};
      this._emit('host.action.accepted', '空调已接受请求', {key: ref}, {ref});
      this._emit('car.comfort.target_changed', c.on ? '温度设定 · ' + c.left + '° / ' + c.right + '°' : '空调已关闭', info, {ref});
      const pending = {key: ref, ref, at: s.now, profileRev: this._meta.profileRev, info};
      this._meta.climateReceipts.push(pending);
      this._schedule('receipt', s.now + 350, pending);
      return ok('空调已调整', info);
    }

    _climateReceipt(p) {
      const m = this._meta;
      m.climateReceipts = m.climateReceipts.filter(item => item.key !== p.key);
      if (p.profileRev === m.profileRev) {
        this._emit('host.action.applied', '空调设定已回执', {key: p.key, ...p.info}, {at: p.at, ref: p.ref, personal: true});
      }
    }

    _setMusic(playing) {
      const s = this.state, media = s.media;
      this._clear('song');
      media.playing = playing;
      this._meta.play = playing ? {start: s.now - Math.round(media.position * 1000)} : null;
      if (playing) this._schedule('song', this._meta.play.start + Math.round(media.duration * 1000));
    }

    _musicEvent(message, ref) {
      this._emit('media.player.changed', message, this.state.media, {ref, personal: true});
    }

    _play(message, ref) {
      this._setMusic(true);
      this._musicEvent(message || '开始播放', ref);
    }

    _setTrack(index) {
      const media = this.state.media, list = this.config.tracks;
      media.index = ((index % list.length) + list.length) % list.length;
      media.duration = list[media.index];
      media.position = 0;
    }

    _songEnded() {
      this._setTrack(this.state.media.index + 1);
      this._play('自动播放下一首');
    }

    _media(p, ref) {
      const s = this.state, m = s.media;
      let action = p.action;
      if (action === 'toggle') action = m.playing ? 'pause' : 'play';
      if (action === 'volume' || action === 'mute') {
        if (action === 'volume') {
          if (!finite(p.volume)) return fail('请指定音量');
          m.volume = between(Math.round(p.volume), 0, 100);
          m.muted = m.volume === 0;
        } else m.muted = p.muted === undefined ? !m.muted : Boolean(p.muted);
        this._emit('os.sound.volume_changed', m.muted ? '已静音' : '音量 ' + m.volume, {volume: m.volume, muted: m.muted}, {ref});
        return ok(m.muted ? '已静音' : '音量 ' + m.volume);
      }
      if (action === 'pause') {
        this._meta.resumeCall = false;
        this._setMusic(false);
        this._musicEvent('音乐已暂停', ref);
        return ok('音乐已暂停');
      }
      if (s.call.status !== 'idle') return fail('通话期间无法播放音乐');
      if (action === 'seek') {
        if (!finite(p.position)) return fail('播放位置无效');
        m.position = between(round(p.position, 1000), 0, m.duration);
        this._emit('media.player.position', '调整播放进度', {index: m.index, position: m.position}, {ref, personal: true});
        if (m.playing && Math.round(m.position * 1000) >= Math.round(m.duration * 1000)) this._songEnded();
        else this._setMusic(m.playing);
        return ok('已定位');
      }
      if (action === 'select') {
        if (!Number.isInteger(p.index) || p.index < 0 || p.index >= this.config.tracks.length) return fail('没有此曲目');
        this._setTrack(p.index);
      } else if (action === 'next' || action === 'prev') this._setTrack(m.index + (action === 'next' ? 1 : -1));
      else if (action !== 'play') return fail('不支持的媒体操作');
      if (m.position >= m.duration) m.position = 0;
      this._play('正在播放 · 曲目 ' + (m.index + 1), ref);
      return ok('开始播放');
    }

    _call(p, ref) {
      const s = this.state;
      if (p.action === 'incoming') {
        if (s.call.status !== 'idle') return fail('已有通话');
        const name = clean(p.name, 40) || '周予';
        s.call = {status: 'ringing', name, startedAt: s.now};
        this._meta.resumeCall = s.media.playing;
        this._emit('os.sound.focus_changed', '来电占用音频焦点', {holder: 'call', audio_zone: 'front'});
        if (s.media.playing) {
          this._setMusic(false);
          this._musicEvent('音乐因来电暂停');
        }
        if (s.speech.status === 'speaking') this._interrupt('来电打断播报');
        this._schedule('ring', s.now + 30000);
        this._emit('phone.calls.call_changed', '来电 · ' + name, s.call, {ref, personal: true});
        return ok('模拟来电');
      }
      if (p.action === 'answer' && s.call.status === 'ringing') {
        this._clear('ring');
        s.call.status = 'active';
        s.call.startedAt = s.now;
        this._emit('phone.calls.call_changed', '正在通话 · ' + s.call.name, s.call, {ref, personal: true});
        return ok('已接听');
      }
      if (p.action === 'reject' && s.call.status === 'ringing') return this._endCall('已拒接', ref);
      if (p.action === 'end' && s.call.status !== 'idle') return this._endCall('通话已结束', ref);
      return fail('当前没有可处理的来电');
    }

    _endCall(reason, ref) {
      const s = this.state, m = this._meta;
      this._clear('ring');
      s.call = idleCall();
      this._emit('phone.calls.call_changed', reason, s.call, {ref, personal: true});
      this._emit('os.sound.focus_changed', '电话已释放音频焦点', {holder: m.resumeCall ? 'media' : 'idle', audio_zone: 'front'});
      if (m.resumeCall && s.power === 'on') this._play('恢复先前音乐');
      m.resumeCall = false;
      return ok(reason);
    }

    _haltAudio(quiet = false) {
      const s = this.state, m = this._meta;
      const wasPlaying = s.media.playing;
      this._setMusic(false);
      this._clear('voice','ring');
      if (s.speech.status === 'speaking' || s.speech.status === 'paused') this._interrupt('停止播报', false, quiet);
      if (!quiet && wasPlaying) this._musicEvent('音乐已暂停');
      if (s.call.status !== 'idle') {
        s.call = idleCall();
        if (!quiet) this._emit('phone.calls.call_changed', '通话结束', s.call, {personal: true});
      }
      m.resumeCall = false;
      m.resumeWake = false;
      m.voice = null;
      if (!quiet) {
        for (const partial of Object.values(m.partials)) {
          this._emit('speech.input.speech_ended', '收音结束，转写未定稿',
            {segment: partial.id, reason: 'stream_closed'}, {personal: true});
        }
      }
      if (s.speech.input && !s.speech.input.final) s.speech.input = null;
      m.partials = {};
    }

    _present(p, ref) {
      if (!Array.isArray(p.items) || p.items.length > 100 || !p.items.every(id => this._known(id))) return fail('展示列表含无效地点');
      const s = this.state;
      s.screen = {items: p.items.slice(), display: clean(p.display) || 'center', rev: s.screen.rev + 1};
      const message = p.items.length ? '屏幕已显示 ' + p.items.length + ' 个地点' : '已清除候选列表';
      this._emit('ui.surface.presented', message, {display: s.screen.display, visible_ids: p.items, rev: s.screen.rev, evidence: 'virtual_frame'},
        {ref, personal: true});
      return ok(message);
    }

    _speech(type, p, ref) {
      const s = this.state, v = s.speech, m = this._meta;
      if (type === 'utterance') {
        const text = clean(p.text, 2048);
        if (!text) return fail('请输入模拟发言');
        const seat = p.seat === undefined ? 0 : p.seat;
        if (seat !== null && !isSeat(seat)) return fail('音区无效');
        if (v.status === 'speaking') {
          this._emit('speech.input.overlap', '检测到重叠语音', zone(seat), {personal: true});
          if (p.interrupt !== false) this._interrupt('因乘员插话停止播报');
        }
        const prior = m.partials[seat];
        const id = prior ? prior.id : 'u' + (++m.inputSeq);
        const rev = prior ? prior.rev + 1 : 1;
        const final = p.final !== false;
        if (!prior) this._emit('speech.input.speech_started', '检测到人声', {segment: id, ...zone(seat)}, {personal: true});
        v.input = {id, rev, seat, text, final};
        if (final) delete m.partials[seat];
        else m.partials[seat] = {id, rev};
        this._emit(final ? 'speech.input.final' : 'speech.input.partial',
          (ZONES[seat] || '未知音区') + (final ? ' · ' : ' · 识别中 · ') + text,
          {segment: id, rev, ...zone(seat), text}, {personal: true});
        if (final) this._emit('speech.input.speech_ended', '发言结束', {segment: id}, {personal: true});
        return ok(final ? '已记录模拟语音' : '已记录中间识别结果');
      }
      if (type === 'speak') {
        if (s.call.status !== 'idle') return fail('电话正在占用音频');
        const segments = (Array.isArray(p.segments) ? p.segments : [p.text]).map(x => clean(x, 512));
        if (!segments.length || segments.length > 100 || segments.some(x => !x)) return fail('请提供 1 至 100 个有效播报片段');
        if (p.segmentMs !== undefined && (!finite(p.segmentMs) || p.segmentMs < 1 || p.segmentMs > 600000)) return fail('片段时长无效');
        if (v.status === 'speaking' || v.status === 'paused') {
          if(p.origin==='navigation')this._interrupt('导航提示打断播报',false,false,'navigation');
          else this._interrupt('新播报替换旧播报');
        }
        const interval = Math.round(p.segmentMs ?? 1800);
        const generation = ++m.speechSeq;
        Object.assign(v, {segments, id: 'a' + generation, generation, status: 'speaking', completed: 0, progress: 0});
        m.voice = {ref, start: s.now, interval, total: segments.length * interval};
        this._emit('speech.output.queued', '播报已入队', {segments, generation}, {ref, personal: true});
        this._emit('speech.output.started', '开始播报 · ' + segments.length + ' 段', {generation, audio_zone: 'front'}, {ref, personal: true});
        this._schedule('voice', s.now + interval);
        return ok('已开始模拟播报');
      }
      if (p.action === 'cancel' || p.action === 'interrupt') {
        if (!['speaking','paused'].includes(v.status)) return fail('暂无播报');
        this._interrupt('手动停止播报');
        return ok('已停止播报');
      }
      if (p.action === 'pause' && v.status === 'speaking') {
        m.voice.paused = s.now;
        this._interrupt('播报已暂停', true);
        return ok('播报已暂停');
      }
      if (p.action === 'resume' && v.status === 'paused' && m.voice) {
        if (s.call.status !== 'idle') return fail('电话正在占用音频');
        const voice = m.voice;
        voice.start += s.now - voice.paused;
        delete voice.paused;
        v.status = 'speaking';
        this._schedule('voice', voice.start + voice.interval * (v.completed + 1));
        this._emit('speech.output.started', '继续播报', {generation: v.generation, from: v.completed}, {ref: voice.ref, personal: true});
        return ok('继续播报');
      }
      return fail('当前没有可执行的播报操作');
    }

    _voiceData() {
      const v = this.state.speech;
      const completed = v.segments.slice(0, v.completed);
      return {generation: v.generation, completed: v.completed, completed_segments: completed,
        evidence: 'virtual_playhead', muted: this.state.media.muted || this.state.media.volume === 0,
        segment_muted: Boolean(this._meta.voice?.segmentMuted), progress: round(v.progress, 1000)};
    }
    _interrupt(reason, pause = false, quiet = false, cause = null) {
      const v = this.state.speech;
      const voice = this._meta.voice;
      this._clear('voice');
      v.status = pause ? 'paused' : 'interrupted';
      if (!quiet) this._emit('speech.output.interrupted', reason + ' · 完整播完 ' + v.completed + ' 段',
        {...this._voiceData(), reason,...(cause?{cause}:{})}, {ref: voice?.ref, personal: true});
      if (!pause) this._meta.voice = null;
    }
    _voiceStep() {
      const s = this.state, v = s.speech, voice = this._meta.voice;
      if (!voice || v.status !== 'speaking') return;
      v.completed++;
      const o = {ref: voice.ref, personal: true};
      this._emit('speech.output.progress', '播完第 ' + v.completed + ' 段 · ' + v.segments[v.completed - 1], this._voiceData(), o);
      if (v.completed >= v.segments.length) {
        v.status = 'completed';
        this._emit('speech.output.completed', '播报完成', this._voiceData(), o);
        this._meta.voice = null;
      } else {
        voice.segmentMuted = false;
        this._schedule('voice', s.now + voice.interval);
      }
    }

    visibleFavorites() {
      const s = this.state;
      if (s.power !== 'on' || !s.profile) return [];
      return (s.favorites || []).filter(item => item.person === s.profile).map(item => item.id);
    }

    visibleReminders() {
      const s = this.state;
      if (s.power !== 'on') return [];
      return clone(s.reminders.filter(r => r.person === null || r.person === s.profile));
    }

    _reminder(type, p, ref) {
      const s = this.state;
      if (type === 'remind') {
        const text = clean(p.text, 512), place = p.place ?? null, boarding = p.onBoardInDays !== undefined;
        if (!text) return fail('请输入提醒内容');
        if (place !== null && !this._known(place)) return fail('提醒位置无效');
        if (p.afterMs !== undefined && (!finite(p.afterMs) || p.afterMs < 0 || p.afterMs > 365 * DAY)) return fail('提醒时间无效');
        if (boarding && (!Number.isInteger(p.onBoardInDays) || p.onBoardInDays < 1 || p.onBoardInDays > 365 ||
          place !== null || p.afterMs !== undefined || !s.profile || (p.person !== undefined && p.person !== s.profile)))
          return fail('上车提醒只限当前主驾，请单独指定 1 至 365 天后的上车条件');
        if (p.afterMs === undefined && !place && !boarding) return fail('请选择提醒时间或地点');
        const due = p.afterMs === undefined ? null : s.now + Math.round(p.afterMs);
        const person = p.person === undefined ? s.profile : p.person;
        if (person !== null && !s.people.includes(person)) return fail('提醒对象无效');
        if (person === null && p.person !== null) return fail('请指定提醒对象或选择共享');
        const id = 'r' + (++this._meta.reminderSeq);
        const reminder = {id, text, due, place, person, status: 'pending'};
        if (boarding) reminder.onBoardDay = calendarDay(s.now) + p.onBoardInDays;
        s.reminders.push(reminder);
        if (due !== null && due > s.now) this._schedule('reminder', due, {id});
        this._emit('host.action.applied', '已添加提醒', {id}, {ref, personal: true});
        this._checkReminders(s.location);
        return ok('已添加提醒', {id});
      }
      const r = s.reminders.find(item => item.id === p.id && (item.person === null || item.person === s.profile));
      if (!r || !['pending','due'].includes(r.status)) return fail('没有可处理的提醒');
      if (type === 'dismissReminder' && r.status !== 'due') return fail('这项提醒尚未触发');
      r.status = type === 'cancelReminder' ? 'cancelled' : 'done';
      this._queue = this._queue.filter(job => job.type !== 'reminder' || job.data.id !== r.id);
      this._emit(type === 'cancelReminder' ? 'time.reminder.cancelled' : 'host.action.applied',
        type === 'cancelReminder' ? '提醒已取消' : '提醒已确认', {id: r.id}, {ref, personal: r.person !== null});
      return ok(type === 'cancelReminder' ? '已取消提醒' : '已确认');
    }

    _checkReminders(place) {
      const s = this.state;
      if (s.power !== 'on') return;
      for (const r of s.reminders) {
        if (r.status !== 'pending' || (r.person !== null && r.person !== s.profile)) continue;
        if (r.onBoardDay !== undefined) {
          if (calendarDay(s.now) > r.onBoardDay) {
            r.status = 'expired';
            this._emit('time.reminder.expired', '到期日已过，未触发上车提醒', {id:r.id}, {personal:true});
            continue;
          }
          if (this._meta.boardedAt == null || calendarDay(this._meta.boardedAt) !== r.onBoardDay) continue;
        }
        if (r.due !== null && r.due > s.now) continue;
        if (r.place !== null && r.place !== place) continue;
        r.status = 'due';
        r.triggeredAt = s.now;
        this._emit('time.reminder.due', '提醒 · ' + r.text, r, {personal: r.person !== null});
      }
    }

    snapshot() {
      return clone({schema: 'vehicle-sim/1', config: this.config, state: this.state, actions: this.actions,
        events: this.events, dropped: this._meta.dropped});
    }

    // Replay observable actions from a clean instance. In particular, never install
    // queue entries, route objects or private mutable state from imported JSON.
    _replace(actions, untilMs, config, expected) {
      if (!Array.isArray(actions) || !Number.isSafeInteger(untilMs) || untilMs < 0 || untilMs > 3650 * DAY) throw new TypeError('无效的回放时间或指令');
      const next = new VehicleSim({...config, city: this.city});
      const jump = at => {
        while (at - next.state.now > WEEK) next.advance(WEEK);
        next.advance(at - next.state.now);
      };
      for (const action of actions) {
        if (!action || typeof action.type !== 'string' || !Number.isSafeInteger(action.at) ||
            action.at < next.state.now || action.at > untilMs || !action.payload || typeof action.payload !== 'object' ||
            Array.isArray(action.payload)) throw new TypeError('操作记录无效或顺序错误');
        jump(action.at);
        next.dispatch(action.type, action.payload);
      }
      jump(untilMs);
      if (expected && JSON.stringify(next.state) !== JSON.stringify(expected)) throw new TypeError('存档与操作记录不一致');
      Object.assign(this, next);
      return this;
    }
    restore(snapshot) {
      if (!snapshot || snapshot.schema !== 'vehicle-sim/1' || !snapshot.state || !snapshot.config) throw new TypeError('无效的模拟存档');
      return this._replace(snapshot.actions, snapshot.state.now, snapshot.config, snapshot.state);
    }
    replay(actions = this.actions, untilMs = actions.at(-1)?.at ?? 0) {
      return this._replace(actions, untilMs, this.config);
    }
  }

  root.VehicleSim = VehicleSim;
  if (typeof module !== 'undefined' && module.exports) module.exports = VehicleSim;
})(globalThis);
