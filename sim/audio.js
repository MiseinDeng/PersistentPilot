(function makeAudio() {
  'use strict';

  // The score is written in eighths. Dots sustain the previous note and dashes rest.
  // Each harmony has an independent bass and four upper voices, low to high.
  const chords = {
    D: [38,54,57,61,64], D6: [38,54,57,59,64], G: [31,54,57,59,62],
    A: [33,52,55,59,61], Bm: [35,54,57,61,62], Fsm: [42,52,57,61,64],
    Em: [40,55,59,62,66], A6: [33,52,57,61,66], C: [36,52,55,59,62],
    F: [41,52,57,60,67], F6: [41,53,57,60,62], Am: [33,52,55,60,64],
    Gm: [31,53,57,58,62], Dm: [38,53,57,60,64], C7: [36,52,55,58,62],
    Bb: [34,53,57,62,65], Cm: [36,51,55,58,62], Eb: [39,53,55,58,62],
    Ab: [32,51,55,58,60], Fm: [41,51,55,56,60], Bb6: [34,53,55,60,62],
    Bm7: [35,54,57,62,66], G6: [31,52,55,59,62], D7: [38,54,57,60,64],
    Am7: [33,52,55,59,60], C6: [36,52,55,57,62], Ems: [40,52,55,59,64],
    Asus: [33,52,55,59,62]
  };
  const tracks = [
    { // 日落航线 · electric piano, brushed drums and glass
      length: 180, bars: 64, form: 'IABVAQBO', velocity: 1.02,
      A: [
        'G B4 . D5 . . A4 - F#4', 'D A4 . . - E5 . D5 C#5',
        'Fsm A4 . . C#5 E5 . - C#5', 'Bm B4 . . . - - A4 F#4',
        'Em G4 . B4 D5 F#5 . . D5', 'A E5 . . - C#5 B4 A4 .',
        'D6 F#4 . . A4 B4 . E5 .', 'D D5 . . . - - - A4'
      ],
      B: [
        'Bm F#5 . . E5 D5 . - B4', 'A C#5 . E5 . . A4 . -',
        'G B4 . A4 . F#4 A4 B4 .', 'D E5 . . C#5 D5 . . -',
        'Em B4 . G4 B4 D5 . . F#5', 'Fsm E5 . . - C#5 . . B4',
        'G A4 . . G4 B4 . . D5', 'A C#5 . B4 . A4 . - -'
      ]
    },
    { // 清晨来信 · fingerpicked nylon, bell and soft wood percussion
      length: 160, bars: 64, form: 'IAAVBQAO', velocity: 1.1,
      A: [
        'F A4 . C5 . E5 . D5 C5', 'Am A4 . . G4 . - E4 G4',
        'Dm F4 . A4 C5 D5 . . A4', 'F6 C5 . . . - - D5 C5',
        'Bb F5 . D5 . C5 . A4 .', 'Gm G4 . A4 . Bb4 . D5 .',
        'C7 C5 . . Bb4 G4 . E4 .', 'F6 F4 . . . - - G4 .'
      ],
      B: [
        'Dm A4 D5 F5 . . E5 D5 .', 'Gm D5 . Bb4 . A4 . - G4',
        'C7 E5 . . D5 C5 . Bb4 G4', 'F A4 . . . - - C5 .',
        'Gm D5 . . Bb4 G4 . A4 .', 'Am C5 A4 . . - G4 E4 .',
        'Bb F4 . A4 . Bb4 D5 . .', 'C7 C5 . . . - C5 Bb4 G4'
      ]
    },
    { // 夜色漫游 · slow pocket, syncopated electric piano
      length: 144, bars: 48, form: 'IABVBO', velocity: 1.06,
      A: [
        'Cm G4 . - Bb4 . D5 . .', 'Ab C5 . . - G4 . Eb4 .',
        'Eb F4 . - G4 Bb4 . . D5', 'Bb6 C5 . . - Bb4 . F4 -',
        'Fm Ab4 . . C5 . . G4 .', 'Gm F4 . - D4 . F4 G4 .',
        'Ab Bb4 . . . - C5 Eb5 .', 'Gm D5 . . - Bb4 . . -'
      ],
      B: [
        'Ab Eb5 . . - C5 Bb4 . .', 'Bb6 D5 . F5 . . C5 . -',
        'Gm Bb4 . . D5 . . G4 .', 'Cm G4 . Eb4 . - G4 Bb4 .',
        'Fm C5 . . Ab4 . G4 F4 .', 'Bb6 D4 . . F4 . - C5 .',
        'Eb Bb4 . . G4 . . - F4', 'Gm D4 . F4 . G4 . . -'
      ]
    },
    { // 木星以南 · suspended string pads, distant arpeggios
      length: 192, bars: 48, form: 'IABQAO', velocity: .95,
      A: [
        'Em B4 . . . F#5 . . .', 'C E5 . . . . - D5 .',
        'G B4 . . D5 . . . A4', 'D6 F#4 . . . . . - -',
        'Em G4 . . . B4 . . .', 'C D5 . . . E5 . . G5',
        'Asus E5 . . . D5 . . .', 'Bm7 B4 . . . - - A4 .'
      ],
      B: [
        'C G5 . . E5 . . D5 .', 'D A4 . . . . . F#4 .',
        'Ems G4 . . B4 . . E5 .', 'Bm7 D5 . . . F#5 . . .',
        'G D5 . . . . . B4 .', 'Asus A4 . . . . - G4 .',
        'C B4 . . . G4 . D5 .', 'D6 E5 . . . . . - -'
      ]
    },
    { // 远岸 · 3/4 piano and muted strings
      length: 150, bars: 60, meter: 3, form: 'IABVABQO', velocity: 1.14,
      A: [
        'G6 D5 . B4 A4 G4 .', 'D F#4 . A4 . D5 .',
        'Em E5 . . D5 B4 .', 'Bm7 A4 . . . - B4',
        'C G4 . E4 . D4 .', 'Am7 E4 . G4 B4 C5 .',
        'D7 A4 . C5 . F#4 .', 'G6 G4 . . . - D5'
      ],
      B: [
        'C E5 . D5 . C5 B4', 'G D5 . . B4 A4 .',
        'Am7 C5 . G4 . A4 B4', 'D7 A4 . . . - F#4',
        'Ems G4 . B4 . E5 .', 'C6 D5 . E5 . G5 .',
        'Am E5 . . C5 B4 A4', 'D7 F#4 . . . - A4'
      ]
    }
  ];
  const sampleRate = 24000;
  const tau = 2 * Math.PI;
  const clip = (n, min, max) => Math.max(min, Math.min(max, n));
  const pitches = {C:0,D:2,E:4,F:5,G:7,A:9,B:11};
  function midi(token) {
    return 12 * (Number(token.slice(-1)) + 1) + pitches[token[0]]
      + (token[1] === '#' ? 1 : token[1] === 'b' ? -1 : 0);
  }

  // Handmade instrument samples. A bank is shared by all players and made only on demand.
  const bank = new Map();
  function getInstrument(name) {
    if (bank.has(name)) return bank.get(name);
    const [ref, length, attack] = {
      keys:[57,4,.008], nylon:[57,3,.003], bass:[36,4,.012],
      pad:[57,9,.31], bell:[69,4,.006], felt:[57,4,.011], air:[69,6,.1],
      kick:[36,.47,.001], brush:[36,.27,.002], hat:[36,.15,.005], wood:[36,.18,.001]
    }[name];
    const pcm = new Float32Array(Math.ceil(length * sampleRate));
    const hz = 440 * 2 ** ((ref - 69) / 12);
    const sin = Math.sin;
    const exp = Math.exp;
    let seed = 831, noiseLP = 0, prev = 0;
    for (let i = 0; i < pcm.length; i++) {
      const t = i / sampleRate, x = tau * t * hz;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const raw = seed / 2147483648 - 1;
      noiseLP += (raw - noiseLP) * .31;
      let v = 0;
      switch (name) {
        case 'keys':
          v = (.78 * sin(x + (.09 + .59 * exp(-6*t)) * sin(2.004*x)) +
            .17 * sin(1.003*x) + .08 * sin(2*x) * exp(-3*t)) * exp(-1.28*t);
          break;
        case 'nylon':
          v = (.66 * sin(x) + .24 * sin(2*x) * exp(-t) +
            (.22 * sin(3.001*x) + .07 * sin(4*x) + .08 * sin(5.006*x)) * exp(-3*t) +
            .21 * noiseLP * exp(-100*t)) * exp(-1.91*t);
          break;
        case 'felt':
          v = (.59 * sin(x) + .23 * sin(.997*x) + .20 * sin(2.002*x) * exp(-1.1*t) +
            .13 * sin(3.004*x) * exp(-2.4*t) + .11 * noiseLP * exp(-57*t)) * exp(-1.17*t);
          break;
        case 'bass':
          v = (.83 * sin(x) + (.18 + .12*exp(-5*t)) * sin(2*x) + .07 * sin(3*x)) * exp(-.98*t);
          break;
        case 'pad':
          v = (.33 * sin(.993*x) + .32 * sin(x) + .25 * sin(1.004*x) +
            .08 * sin(2.001*x) + .06 * sin(3.002*x)) * (.84 + .12 * sin(tau*.55*t));
          break;
        case 'bell':
          v = (.84 * sin(x) + .13 * sin(2*x) + .18 * sin(3.98*x) * exp(-9*t)) * exp(-1.78*t);
          break;
        case 'air': {
          const y = x + .17 * sin(tau * 4.6*t) * (1 - exp(-5*t));
          v = (.78 * sin(y) + .13 * sin(2*y) + .03 * sin(3*y) + .025 * noiseLP) * (.91 + .08 * sin(tau * 3*t));
          break;
        }
        case 'kick':
          v = (.88 * sin(tau * (51*t + 1.74 * (1-exp(-44*t)))) + .15 * noiseLP * exp(-116*t)) * exp(-10*t);
          break;
        case 'brush':
          v = ((noiseLP - .25 * raw) * .92 + .27 * sin(tau * 183*t) * exp(-19*t)) * exp(-16*t);
          break;
        case 'hat':
          v = ((raw-prev) * .19 + .15*noiseLP) * exp(-30*t);
          break;
        case 'wood':
          v = (sin(tau * 424*t) * .63 + sin(tau * 672*t) * .31 + .19 * noiseLP) * exp(-35*t);
          break;
      }
      prev = raw;
      pcm[i] = v * Math.min(1, t/attack, (length-t)/.03);
    }
    const instr = {pcm, ref};
    bank.set(name, instr);
    return instr;
  }

  // Render one bar plus tails, keeping memory bounded even in multi-day simulations.
  function mixBlock(ctx, length) {
    const buffer = ctx.createBuffer(2, Math.ceil(length * sampleRate), sampleRate);
    const l = buffer.getChannelData(0), r = buffer.getChannelData(1);
    function play(timbre, pitch, start, duration, volume, pan = 0) {
      if (!volume || duration <= 0) return;
      const {pcm, ref} = getInstrument(timbre);
      const pitchStep = 2 ** ((pitch - ref) / 12);
      const i0 = Math.round(Math.max(0, start) * sampleRate);
      const n = Math.min(Math.floor((pcm.length-1) / pitchStep), Math.floor(duration * sampleRate), l.length-i0);
      const fade = Math.max(1, Math.floor(Math.min(n*.42, sampleRate * (timbre === 'pad' ? .65 : .18))));
      const left = volume * (1 - pan * .66), right = volume * (1 + pan * .66);
      for (let i = 0, x = 0; i < n; i++, x += pitchStep) {
        const p = x | 0;
        const value = (pcm[p] + (pcm[p + 1] - pcm[p]) * (x - p)) * Math.min(1, (n - i) / fade);
        l[i0+i] += left * value;
        r[i0+i] += right * value;
      }
    }
    function finish(echo, wet, gain = 1, fadeLast = false) {
      const d = Math.round(echo * sampleRate);
      // Small early reflections, then a stereo cross-delay. Taper the overlapped tail.
      for (let i = 0; i < l.length; i++) {
        const t = i / sampleRate, left = l[i], right = r[i];
        const fade = Math.min(1, (length-t) / .11) * gain *
          (fadeLast ? clip((length-1.46-t) / 1.4, 0, 1) : 1);
        const sl = left + (i >= d ? r[i-d] * wet : 0) + (i >= 784 ? r[i-784] * .085 : 0);
        const sr = right + (i >= d ? l[i-d] * wet : 0) + (i >= 1102 ? l[i-1102] * .085 : 0);
        l[i] = fade * sl / (1 + Math.abs(sl) * .34);
        r[i] = fade * sr / (1 + Math.abs(sr) * .34);
      }
      return buffer;
    }
    return {play,finish};
  }

  function musicBar(ctx, index, number) {
    const track = tracks[index], meter = track.meter || 4;
    const bar = track.length / track.bars, beat = bar / meter;
    const {play,finish} = mixBlock(ctx, bar + 1.46);
    const part = track.form[Math.floor(number / 8)], slot = number % 8;
    const final = number === track.bars - 1;
    const line = final ? ['D6 D5 . . . . . . .', 'F6 F4 . . . . . . .',
      'Cm C5 . . . . . . .', 'Ems E5 . . . . . . .', 'G6 G4 . . . . .'][index]
      : track[part === 'B' || part === 'Q' ? 'B' : 'A'][slot];
    const [chord, ...notes] = line.split(' ');
    const h = chords[chord];
    const light = part === 'Q' || part === 'I' && slot < 3 || part === 'O' && slot > 4;
    const lift = part === 'B' || part === 'V';
    const swing = [.048, .007, .085, .0, .013][index];
    const at = b => (b + (b % 1 === .5 ? swing : 0)) * beat;
    const hit = (sound, b, level, pan) => play(sound, 36, at(b), .53, level, pan);
    function bass(b, length, interval = 0, level = .2) {
      play('bass', h[0] + interval, at(b), length * beat, level);
    }
    function harmony(sound, b, length, level, roll = .016) {
      for (let k = 1; k <= 4; k++) {
        play(sound, h[k], at(b) + roll * (k-1), length * beat, level * (k === 4 ? .87 : 1), (k-2.8) * .31);
      }
    }
    function pick(sound, pattern, level, step = .5) {
      pattern.forEach((k, n) => {
        if (k === 0) return;
        play(sound, h[k], at(n*step), beat*1.65, level*(n%2 ? .79 : 1), k%2 ? -.4 : .36);
      });
    }

    if (final) {
      bass(0,meter);
      harmony('pad',0,meter+.34,.061);
      harmony(index === 1 ? 'nylon' : 'felt',0,meter,.11,.048);
    } else {
      switch (index) {
        case 0:
          harmony('keys',0,1.85,.101);
          harmony('keys',2.5,1.35,.074);
          if (light || lift) harmony('pad',0,4.65,.042);
          bass(0,2.1);
          if (!light) {
            bass(2.5,.98,slot%2 ? 0 : 7,.155);
            hit('kick',0,.29); hit('kick',2.5,.215);
            hit('brush',1,.17,.09); hit('brush',3,.15,.09);
            if (slot%4 === 3) hit('wood',3.75,.062,.36);
          }
          if (lift) pick('nylon',[0,2,0,3,0,0,4,3],.073);
          break;
        case 1:
          bass(0,1.82,0,.172); bass(2,1.58,7,.13);
          pick('nylon',slot % 2 ? [1,2,3,2,4,2,3,4] : [1,3,2,4,3,1,2,3],.16);
          if (lift || light) harmony('pad',.05,4.6,.033);
          if (!light) {
            hit('kick',0,.225); hit('kick',2,.15);
            hit('wood',.5,.073,.32); hit('wood',2,.07,.32); hit('wood',3.5,.062,.32);
            hit('brush',3,.112,-.22);
          }
          break;
        case 2:
          harmony('keys',0,1.15,.096);
          harmony('keys',1.5,1.85,.072);
          if (slot%2) harmony('keys',3.5,.48,.048);
          harmony('pad',0,4.75,.043,.068);
          bass(0,1.52); bass(1.75,1.09,0,.164); bass(3,.73,12,.093);
          if (!light) {
            hit('kick',0,.34); hit('kick',1.75,.2); hit('kick',2.5,.235);
            hit('brush',1,.215,.12); hit('brush',3,.22,.12);
            if (lift) hit('hat',3.75,.083,-.31);
          }
          break;
        case 3:
          harmony('pad',0,4.98,.099,.087);
          harmony('keys',0,3.4,.061,.12);
          bass(0,3.99,0,.148);
          pick('bell',slot%2 ? [3,0,2,1,0,4,0,3] : [1,0,3,0,4,0,2,0],.069);
          if (!light) {
            hit('kick',0,.13); hit('hat',1.5,.045,-.35); hit('hat',3,.051,.35);
          }
          break;
        case 4:
          bass(0,2.44,0,.142);
          pick('felt',[1,3,2,4,3,2],.139);
          harmony('pad',0,3.85,.055,.048);
          if (!light) {
            hit('kick',0,.12);hit('brush',1,.068,-.15);hit('brush',2,.063,.16);
            harmony('nylon',1,.8,.051);harmony('nylon',2,.8,.043);
          }
          break;
      }
      if (index < 3 && (!light || slot > 0)) {
        for (let i = 0; i < 8; i++) {
          hit('hat',i/2,(i%2 ? .126 : .067)*(light ? .49 : 1),i%2 ? .28 : -.18);
        }
      }
    }

    const lead = (part === 'V' ? ['nylon','felt','air','keys','air'] :
      ['bell','felt','keys','air','felt'])[index];
    const level = ({nylon:.163, air:.089, bell:.136, keys:.172, felt:.196})[lead];
    const sparse = part === 'Q' || (part === 'I' && slot === 1);
    for (let i = 0; i < notes.length; i++) {
      if (notes[i] === '-' || notes[i] === '.' || (sparse && i > 1)) continue;
      let j = i+1;
      while (notes[j] === '.') j++;
      const note = midi(notes[i]), b = i/2;
      const start = at(b) + (number%3) * .006;
      const duration = Math.max(.145, at(j/2) - at(b) + (lead === 'air' ? .095 : .32));
      play(lead,note,start,duration,level * (i%2 ? .84 : 1),.08);
      if (lift && i === 0) play('bell', note, start+.057, duration, .026, -.45);
    }
    return finish(beat * .75, [.125,.114,.145,.26,.164][index], track.velocity, final);
  }

  function ringBlock(ctx) {
    const block = mixBlock(ctx, 3.9);
    [[0,76],[.19,81],[.43,78],[.67,73]].forEach(([t,n]) => {
      block.play('bell', n, t, 1.22, .108, 0);
      block.play('keys', n-12, t, 1.12, .069, -.1);
    });
    return block.finish(.31,.148);
  }
  class CabinAudio {
    constructor() {
      this._ctx = null;
      this._master = null;
      this._stream = null;
      this._cache = new Map();
      this._rate = 1;
      this._level = 0;
    }

    // Only the page's trusted user gesture calls this. Updates alone cannot activate sound.
    async unlock() {
      try {
        const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!Audio) return false;
        if (!this._ctx || this._ctx.state === 'closed') {
          const ctx = this._ctx = new Audio({latencyHint:'interactive'});
          this._master = ctx.createGain();
          this._level = this._master.gain.value = 0;
          this._master.connect(ctx.destination);
          this._stream = null;
          this._cache.clear();
        }
        if (this._ctx.state !== 'running') await this._ctx.resume();
        return this._ctx?.state === 'running';
      } catch {
        return false;
      }
    }

    _buffer(index, bar) {
      const key = index * 1000 + bar;
      if (!this._cache.has(key)) {
        const sound = index === -1 ? ringBlock(this._ctx) : musicBar(this._ctx, index, bar);
        this._cache.set(key, sound);
        if (this._cache.size > 6) this._cache.delete(this._cache.keys().next().value);
      }
      return this._cache.get(key);
    }

    _stop() {
      const stream = this._stream;
      if (!stream) return;
      this._stream = null;
      const now = this._ctx.currentTime;
      const fade = stream.bus.gain;
      if (fade.cancelAndHoldAtTime) fade.cancelAndHoldAtTime(now);
      else {
        const value = fade.value;
        fade.cancelScheduledValues(now);
        fade.setValueAtTime(value, now);
      }
      fade.linearRampToValueAtTime(0, now+.025);
      for (const node of stream.nodes) node.stop(now+.03);
      if (!stream.nodes.size) stream.bus.disconnect();
    }

    _start(index, position) {
      const track = tracks[index];
      const count = track?.bars || 1;
      const span = track ? track.length / count : 3.9;
      const bar = Math.max(0, Math.floor(position / span));
      this._stop();
      // Build the first bar before measuring the audio origin, even on a cold cache.
      this._buffer(index, bar % count);
      const ctx = this._ctx, bus = ctx.createGain(), origin = ctx.currentTime + .019;
      bus.gain.value = 0;
      bus.gain.setValueAtTime(0, origin);
      bus.gain.linearRampToValueAtTime(1, origin+.029);
      bus.connect(this._master);
      this._stream = {index, span, count, next:bar, origin:origin-position, bus, nodes:new Set()};
    }

    _pump() {
      const s = this._stream, ctx = this._ctx;
      // A delayed animation frame must not enqueue a burst of missed bars.
      s.next = Math.max(s.next, Math.floor((ctx.currentTime - s.origin) / s.span));
      while (s.origin + s.next * s.span < ctx.currentTime + .7) {
        const when = s.origin + s.next * s.span;
        const buffer = this._buffer(s.index,s.next % s.count);
        s.next++;
        const start = Math.max(when, ctx.currentTime+.006);
        if (start-when >= buffer.duration) continue;
        const node = ctx.createBufferSource();
        node.buffer = buffer;
        node.connect(s.bus);
        s.nodes.add(node);
        node.onended = () => {
          s.nodes.delete(node);
          node.disconnect();
          if (!s.nodes.size && s !== this._stream) s.bus.disconnect();
        };
        node.start(start,start-when);
      }
    }

    update(state, paused = false, rate = 1) {
      const ctx = this._ctx, m = state?.media;
      if (!ctx || ctx.state === 'closed') return;
      const call = state?.call?.status || 'idle';
      const vol = m && !m.muted ? clip(Number(m.volume) || 0,0,100) / 100 : 0;
      if (paused || !vol || state.power !== 'on' || call === 'active' ||
          (call !== 'ringing' && !m.playing) || ctx.state !== 'running') {
        this._stop();
        return;
      }

      const index = call === 'ringing' ? -1 : clip(Math.trunc(m.index) || 0,0,4);
      const duck = state.speech?.status === 'speaking' ? .19 : 1;
      const level = .92 * Math.pow(vol,1.08) * duck;
      if (this._level !== level) {
        this._master.gain.setTargetAtTime(level,ctx.currentTime,level < this._level ? .024 : .068);
        this._level = level;
      }
      const position = index === -1 ? 0 :
        clip(Number(m.position) || 0, 0, tracks[index].length-.001);
      const stream = this._stream;
      // Simulated time may run 60× faster. Keep musical pitch and tempo steady; when
      // real time returns, rejoin the simulator's play position using a short fade.
      if (!stream || stream.index !== index || (index !== -1 && rate === 1 &&
        (this._rate !== 1 || Math.abs(ctx.currentTime - stream.origin - position) > .48))) {
        this._start(index, position);
      }
      this._rate = rate;
      this._pump();
    }

    dispose() {
      const ctx = this._ctx;
      this._stop();
      this._cache.clear();
      this._ctx = this._master = null;
      if (ctx && ctx.state !== 'closed') return ctx.close().catch(() => {});
    }
  }

  globalThis.CabinAudio = CabinAudio;
})();
