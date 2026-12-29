'use strict';

const EVENT_LIMIT = 48;
const CHARACTER_LIMIT = 24_000;
const TURN_GAP = 120_000;

const vocabulary = {
  route: /导航|路线|目的地|途经|经停|顺路|改道|到达|开往|\b(navigat\w*|route|destination|waypoint)\b/iu,
  estimate: /估时|绕行|多花|多长时间|多久|几分钟|\b(detour|estimate|eta)\b/iu,
  list: /候选|选项|推荐|列表|屏幕|屏上|卡片|第[零一二三四五六七八九十百两\d]+[个项家处站]|\b(options?|list|screen|recommend\w*)\b/iu,
  speech: /播报|播完|说完|念完|念过|朗读|听清|听到|再说一遍|\b(read aloud|repeat|announcement)\b/iu,
  favorite: /收藏|取消收藏|\b(favou?rites?|bookmark)\b/iu,
  reminder: /提醒|备忘|闹钟|\b(remind\w*|alarm)\b/iu,
  climate: /空调|温度|风量|暖风|冷风|太冷|太热|降温|升温|制冷|[℃°]|\b(temperature|climate|heater|too hot|too cold)\b/iu,
  media: /音乐|歌曲|播放|切歌|音量|静音|[上下这那一]首|\b(music|song|track|volume|mute|playlist)\b/iu,
  call: /电话|来电|通话|挂断|接听|\b(phone|call|hang up)\b/iu,
  environment: /电量|续航|天气|网络|车速|位置|在哪|\b(battery|range|weather|network|location)\b/iu,
};

const deferred = /稍后|等.{0,16}(?:后|时|了|再)|到.{0,16}(?:后|时|了|再)|待会|明天|下次|以后|先.{0,20}再|\b(later|tomorrow|next time|when we|after we)\b/iu;
const fillers = /麻烦|请问|帮我|给我|我们|一下|这个|那个|刚才|现在|之前|谢谢|可以|能不能|\b(?:please|could|would|that|this|with|then|the|you|ours?)\b/giu;
const operationTopics = new Map(Object.entries({
  navigate: 'route', addStop: 'route', removeStop: 'route', endRoute: 'route', estimate: 'estimate',
  present: 'list', speak: 'speech', speech: 'speech', remind: 'reminder', cancelReminder: 'reminder',
  dismissReminder: 'reminder', media: 'media', call: 'call', favorite: 'favorite',
}));

function topics(text) {
  return Object.keys(vocabulary).filter(topic => vocabulary[topic].test(text));
}

function terms(text) {
  const tokens = new Set();
  const parts = text.toLowerCase().normalize('NFKC').replace(fillers, ' ')
    .match(/[a-z\d]{2,}|\p{Script=Han}+/gu) || [];
  for (const part of parts) {
    if (/^[a-z\d]/.test(part)) {
      tokens.add(part);
      continue;
    }
    for (let start = 0; start < part.length - 1; start++) {
      tokens.add(part.slice(start, start + 2));
      if (start + 3 <= part.length) tokens.add(part.slice(start, start + 3));
    }
  }
  return tokens;
}

function eventTopic(event, data) {
  if (event.name === 'nav.route.estimate' || event.name === 'host.action.failed') return 'estimate';
  if (event.name.startsWith('nav.route.')) return 'route';
  if (event.name.startsWith('time.reminder.')) return 'reminder';
  if (event.name.startsWith('car.comfort.')) return 'climate';
  if (event.name.startsWith('media.player.') || event.name === 'os.sound.volume_changed') return 'media';
  if (event.name === 'phone.calls.call_changed') return 'call';
  if (event.name === 'host.action.applied' && data.operation === 'favorite') return 'favorite';
  if (event.name.startsWith('host.action.')) {
    if (typeof data.id === 'string' && /^r\d+$/.test(data.id)) return 'reminder';
    if (data.key || data.type === 'climate') return 'climate';
    return operationTopics.get(data.type);
  }
  if (/^(?:hw\.(?:position|energy|environment)\.|os\.network\.)/.test(event.name)) return 'environment';
}

function sameTurn(first, second) {
  return first && second && first.session === second.session && second.at - first.at >= 0 &&
    second.at - first.at <= TURN_GAP;
}

function observe(history) {
  const rows = [], lists = [], overlaps = [], voices = new Map(), transcripts = new Map();
  const identities = new Map(), boundaries = new Map(), receipts = new Map();
  const seatVersions = new Map();
  let session = 0, stream = 0, boot, scope, lastFinal, lastAt, lastSequence;
  for (const event of history) {
    if (event?.kind !== 'obs' || typeof event.name !== 'string' || !event.id) continue;
    const at = Number.isFinite(event.seen) ? event.seen : event.at;
    if (!Number.isFinite(at)) continue;
    const data = event.data || {};
    const identity = JSON.stringify([event.boot, event.scope, event.id, at, event.name]);
    const previousObservations = identities.get(identity);
    if (previousObservations) {
      const serialized = JSON.stringify(event);
      if (previousObservations.some(previous => previous === event || JSON.stringify(previous) === serialized)) continue;
      previousObservations.push(event);
    } else {
      identities.set(identity, [event]);
    }
    const row = {event, data, at, index: rows.length};
    rows.push(row);
    const sequence = /^e\d+$/.test(event.id) ? Number(event.id.slice(1)) : undefined;
    const newStream = at < lastAt || sequence < lastSequence;
    if (newStream) stream++;
    if (newStream || (boot !== undefined && event.boot !== boot) ||
        (scope !== undefined && event.scope !== undefined && event.scope !== scope) ||
        ['os.user.profile_changed', 'os.lifecycle.ready'].includes(event.name)) {
      session++;
      boundaries.set(session, row);
      seatVersions.clear();
      lastFinal = undefined;
    }
    lastAt = at;
    lastSequence = sequence;
    boot = event.boot;
    if (event.scope !== undefined) scope = event.scope;
    row.session = session;
    if (event.ref) row.receiptKey = `${stream}:${event.ref}`;

    const seat = Number.isInteger(data.seat) && data.seat >= 0 && data.seat < 4 ? data.seat : null;
    if (event.name === 'hw.cabin.occupancy_changed' && seat !== null) seatVersions.set(seat, row);
    // An audio channel carries continuity only until the next occupancy or session boundary.
    if (seat !== null && data.input_zone !== 'unknown') {
      row.seat = seat;
      row.seatChange = seatVersions.get(seat);
      row.speaker = `${session}:${seat}:${row.seatChange?.index ?? ''}`;
    }
    row.lead = sameTurn(lastFinal, row) ? lastFinal : undefined;

    if (event.name.startsWith('speech.input.') && data.segment != null) {
      const key = JSON.stringify([session, data.segment]);
      const previous = transcripts.get(key);
      if (event.name === 'speech.input.speech_ended' && previous && !previous.final) transcripts.delete(key);
      if (['speech.input.final', 'speech.input.partial'].includes(event.name) && typeof data.text === 'string' &&
          (!previous || (!previous.final && (event.name === 'speech.input.final' || data.rev >= previous.data.rev)))) {
        row.final = event.name === 'speech.input.final';
        row.topics = topics(data.text);
        transcripts.set(key, row);
        if (row.final) lastFinal = row;
      }
    } else if (event.name === 'speech.input.overlap') {
      overlaps.push(row);
    } else if (event.name === 'ui.surface.presented' && Array.isArray(data.visible_ids)) {
      lists.push(row);
    } else if (event.name.startsWith('speech.output.')) {
      const id = data.generation ?? event.ref ?? event.id;
      const key = JSON.stringify([session, id]);
      const voice = voices.get(key) || {progress: new Map(), lead: row.lead, id};
      voices.set(key, voice);
      voice.last = row;
      switch (event.name) {
        case 'speech.output.queued': voice.queued = row; break;
        case 'speech.output.started': voice.started = row; break;
        case 'speech.output.progress': voice.progress.set(data.completed, row); break;
        case 'speech.output.completed':
        case 'speech.output.interrupted': voice.terminal = row; break;
      }
    } else {
      row.topic = eventTopic(event, data);
      if (row.receiptKey && row.topic && event.name !== 'car.comfort.target_changed') receipts.set(row.receiptKey, row);
    }
  }
  return {rows, lists, overlaps, voices: [...voices.values()], transcripts: [...transcripts.values()], boundaries, receipts, seatVersions, session};
}

function matchesInput(row, input) {
  return input && row.data.segment === input.id && row.data.rev === input.rev && row.data.text === input.text &&
    (row.data.seat ?? null) === (input.seat ?? null) && row.final === input.final;
}

module.exports = function select(history, current) {
  if (!Array.isArray(history) || current?.available === false) return [];
  const {rows, lists, overlaps, voices, transcripts, boundaries, receipts, seatVersions, session} = observe(history);
  const newest = (first, second) => second.index - first.index;
  const finals = transcripts.filter(row => row.final).sort(newest);
  const anchor = transcripts.filter(row => matchesInput(row, current?.speech?.input)).sort(newest)[0];
  const focus = anchor || finals.find(row => row.session === session);
  const queries = terms(focus?.data.text || '');
  const scores = new Map();
  const overlap = (text = '') => {
    if (!queries.size) return 0;
    if (scores.has(text)) return scores.get(text);
    let score = 0;
    for (const token of terms(text)) if (queries.has(token)) score += token.length > 2 ? 2 : 1;
    const capped = Math.min(score, 30);
    scores.set(text, capped);
    return capped;
  };
  const sameSpeaker = row => Boolean(focus?.speaker && focus.speaker === row?.speaker);
  const own = finals.filter(row => row !== focus && sameSpeaker(row));
  const activeTopics = focus?.topics?.length ? focus.topics : own.find(row => row.topics.length)?.topics || [];
  const inFocus = row => row?.topics?.some(topic => activeTopics.includes(topic));
  const selected = new Map();
  function keep(row, priority) {
    if (row && priority > (selected.get(row) ?? -Infinity)) selected.set(row, priority);
  }
  function keepTurn(row, priority) {
    if (!row) return;
    keep(row, priority);
    keep(row.seatChange, priority - 26);
    keep(boundaries.get(row.session), priority - 34);
  }
  function ranked(items, count, score, rowOf = row => row) {
    return items.map(item => ({item, score: score(item), row: rowOf(item)}))
      .sort((first, second) => second.score - first.score || newest(first.row, second.row))
      .slice(0, count).map(entry => entry.item);
  }

  keepTurn(focus, 200);
  own.slice(0, 3).forEach((row, index) => keepTurn(row, 151 - 3 * index));
  transcripts.filter(row => !row.final && row.session === session).sort(newest).slice(0, 5)
    .forEach(row => keepTurn(row, 125));

  // Keep a small shared tail and one independent line per active audio channel.
  const keptChannels = new Set();
  for (const row of finals) {
    if (row.session !== session || !row.speaker || keptChannels.has(row.speaker) ||
        row.seatChange !== seatVersions.get(row.seat)) continue;
    keptChannels.add(row.speaker);
    keepTurn(row, 123);
  }
  finals.filter(row => row.session === session).slice(0, 5).forEach(row => keepTurn(row, 115));

  const dialogueScore = row => (row.session === session ? 10 : 0) + (sameSpeaker(row) ? 8 : 0) +
    2 * overlap(row.data.text);
  for (const topic of activeTopics) {
    ranked(finals.filter(row => row !== focus && row.topics.includes(topic)), 4, dialogueScore)
      .forEach(row => keepTurn(row, 138 + Math.min(overlap(row.data.text), 8)));
  }
  ranked(finals.filter(row => row !== focus && overlap(row.data.text) >= 3), 3, dialogueScore)
    .forEach(row => keepTurn(row, 143));
  ranked(finals.filter(row => row !== focus && deferred.test(row.data.text)), 3,
    row => dialogueScore(row) + (inFocus(row) ? 12 : 0)).forEach(row => keepTurn(row, 127));

  const screenReady = row => row.session === session && Array.isArray(current?.screen?.items) &&
    row.data.rev === current.screen.rev && row.data.display === current.screen.display &&
    row.data.visible_ids.length === current.screen.items.length &&
    row.data.visible_ids.every((id, index) => id === current.screen.items[index]);
  const groupScore = row => (row.session === session ? 10 : 0) +
    (sameSpeaker(row.lead) ? 8 : 0) + (inFocus(row.lead) ? 8 : 0) + overlap(row.lead?.data.text);
  const screens = ranked(lists, 3, row => groupScore(row) + (screenReady(row) ? 50 : 0));
  for (const row of screens) {
    const priority = screenReady(row) ? 153 : activeTopics.includes('list') ? 142 : 125;
    keep(row, priority);
    keepTurn(row.lead, priority - 8);
  }
  const shown = lists.findLast(screenReady) || lists.at(-1);
  keep(shown, 150);

  const isCurrentVoice = voice => voice.last.session === session &&
    typeof voice.id === 'number' && `a${voice.id}` === current?.speech?.id;
  const chosenVoices = ranked(voices, 3, voice => groupScore(voice.last) +
    overlap(voice.queued?.data.segments?.slice(0, 8).join(' ')) + (isCurrentVoice(voice) ? 50 : 0), voice => voice.last);
  for (const voice of chosenVoices) {
    const priority = isCurrentVoice(voice) ? 155 : activeTopics.includes('speech') ? 143 : 119;
    const progress = [...voice.progress.values()].sort(newest);
    const silent = row => row.data.muted || row.data.segment_muted;
    keep(voice.terminal, priority);
    keep(progress[0], priority - 1);
    keepTurn(voice.lead, priority - 8);
    keep(voice.queued, priority - 6);
    keep(voice.started, priority - 21);
    const audible = progress.filter(row => !silent(row));
    const muted = progress.filter(silent);
    audible.slice(0, 2).forEach(row => keep(row, priority - 4));
    keep(audible.at(-1), priority - 13);
    keep(muted[0], priority - 2);
    keep(muted.at(-1), priority - 9);
  }
  overlaps.filter(row => row.session === session).slice(-2)
    .forEach(row => keep(row, activeTopics.includes('speech') ? 137 : 109));

  const reminderById = new Map((current?.reminders || []).map(reminder => [reminder.id, reminder]));
  const business = rows.filter(row => row.topic);
  for (const topic of new Set([...activeTopics, 'route', 'estimate', 'reminder', 'favorite', 'call'])) {
    const relevant = business.filter(row => row.topic === topic);
    const explicit = activeTopics.includes(topic);
    const count = explicit ? 4 : 2;
    ranked(relevant, count, row => groupScore(row) + overlap(row.event.message) +
      (row.data.route_rev != null && row.data.route_rev === current?.nav?.rev ? 14 : 0) +
      (row.data.stale ? -6 : 0) + (row.event.name === 'time.reminder.due' ? 4 : 0))
      .forEach(row => {
        keep(row, explicit ? 144 : 109);
        if (row.lead?.topics?.includes(topic)) keepTurn(row.lead, explicit ? 133 : 103);
      });
  }

  const pending = business.filter(row => {
    const reminder = reminderById.get(row.data.id);
    return (row.event.name === 'host.action.accepted' && row.receiptKey && receipts.get(row.receiptKey) === row) ||
      (row.topic === 'reminder' && reminder && ['pending', 'due'].includes(reminder.status));
  });
  ranked(pending, 5, row => groupScore(row)).forEach(row => {
    keep(row, 147);
    if (row.lead?.topics?.includes(row.topic)) keepTurn(row.lead, 139);
  });
  if (current?.nav?.pending) {
    finals.filter(row => row.topics.includes('estimate')).slice(0, 2).forEach(row => keepTurn(row, 148));
  }

  // Preserve the evidence verbatim. Long cumulative playback snapshots use the same
  // budget as other events, so they cannot crowd out the rest of the conversation.
  const output = [];
  let size = 2;
  for (const [row] of [...selected].sort((a, b) => b[1] - a[1] || newest(a[0], b[0]))) {
    if (output.length === EVENT_LIMIT) break;
    const length = JSON.stringify(row.event).length + 1;
    if (size + length > CHARACTER_LIMIT) continue;
    output.push(row);
    size += length;
  }
  return output.sort((first, second) => first.index - second.index).map(row => row.event);
};
