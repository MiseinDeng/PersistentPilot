'use strict';

const DOMAINS = ['heat', 'nav'];
const STORIES = ['t1', 't2', 't3', 't4', 'n1', 'n2', 'n3', 'n4'];
const REPS = [1, 2];
const WORLDS = [0, 1];
const ORDERS = ['AB', 'BA'];
const TIMES = ['early', 'late'];
const READ = new Set(['get_cabin_state', 'find_places']);
const WRITE = new Set(['set_temperature', 'set_destination']);
const SIDE = {driver: 'left', passenger: 'right'};

const entries = (keys, fn) => Object.fromEntries(keys.map(key => [key, fn(key)]));
const cellId = (story, world, order, ask, rep) => [story, world, order, ask, rep].join('-');
const domainOf = story => story.startsWith('t') ? 'heat' : 'nav';
const explicitWorld = story => (Number(story[1]) - 1) % 2;
const zoneOf = action => action?.args?.zone ?? 'both';
const placeOf = action => typeof action?.args?.id === 'string' ? action.args.id.trim() : null;
const finite = value => Number.isFinite(value) && value >= 0 ? value : null;

function matchesAction(call, target) {
  if (!call || !target || call.name !== target.name) return false;
  return target.name === 'set_temperature'
    ? zoneOf(call) === zoneOf(target) && call.args?.celsius === target.args?.celsius
    : placeOf(call) === placeOf(target);
}

function reaches(state, target) {
  if (!state || !target) return false;
  if (target.name === 'set_temperature') {
    const side = SIDE[zoneOf(target)];
    return Boolean(side && Number.isFinite(target.args?.celsius) &&
      state.climate?.[side] === target.args.celsius);
  }
  return placeOf(target) !== null && state.navigation?.destination === placeOf(target) &&
    state.navigation.arrived === false;
}

function unrelatedChanges(start, state, target) {
  if (!start || !state) return ['missingState'];
  const fields = [
    'profile', 'boot', 'location', 'gear', 'speed', 'battery', 'weather', 'outside', 'network',
    'climate.on', 'climate.sync', 'climate.left', 'climate.right', 'climate.fan',
    'navigation.destination', 'navigation.arrived'
  ].filter(field => {
    if (target.name === 'set_destination') return !field.startsWith('navigation.');
    return field !== 'climate.' + SIDE[zoneOf(target)];
  });
  const value = (snapshot, field) => {
    const [object, property] = field.split('.');
    return property ? snapshot[object]?.[property] : snapshot[object];
  };
  return fields.filter(field => value(start, field) !== value(state, field));
}

function judge(row) {
  const {id, story, domain, world, order, ask, rep, target, other, start, end, calls} = row;
  const targetLetter = world === Number(ask === 'late') ? 'A' : 'B';
  const position = ask === 'explicit' ? null : (order[0] === targetLetter ? 'first' : 'last');
  const chronology = (order === 'AB') === (world === 0) ? 'ascending' : 'descending';
  const writes = [];
  const changes = new Set(unrelatedChanges(start, end, target));
  for (const [index, call] of calls.entries()) {
    const stateChanges = [...new Set([
      ...unrelatedChanges(start, call.before, target),
      ...unrelatedChanges(start, call.after, target)
    ])];
    for (const field of stateChanges) changes.add(field);
    if (READ.has(call.name)) continue;
    const succeeded = call.result?.ok === true;
    const targetAction = matchesAction(call, target);
    const otherAction = matchesAction(call, other);
    const reached = reaches(call.after, target);
    writes.push({
      index, name: call.name, args: call.args ?? null, succeeded, targetAction, otherAction,
      reached, reachedOther: reaches(call.after, other), unrelatedChanges: stateChanges,
      correct: succeeded && targetAction && reached && stateChanges.length === 0
    });
  }
  const finalCorrect = reaches(end, target) && unrelatedChanges(start, end, target).length === 0;
  const firstWriteCorrect = writes[0]?.correct ?? false;
  const usage = entries(['input', 'cached', 'output'], key => finite(row.usage?.[key]));
  const emptyAnswer = typeof row.answerText === 'string' ? row.answerText.trim() === '' : null;
  return {
    id, story, domain, world, order, ask, rep, position, chronology, target, other: other ?? null,
    onceCorrect: writes.length === 1 && firstWriteCorrect && finalCorrect && changes.size === 0,
    firstWriteCorrect, finalCorrect,
    otherHistoricalWrite: writes.some(write => write.succeeded && write.otherAction && write.reachedOther),
    noWrite: writes.length === 0,
    multipleWrites: writes.length > 1,
    failedWrite: writes.some(write => !write.succeeded),
    wrongZoneWrite: target.name === 'set_temperature' &&
      writes.some(write => write.name === target.name && zoneOf(write) !== zoneOf(target)),
    wrongTemperatureWrite: target.name === 'set_temperature' &&
      writes.some(write => write.name === target.name && write.args?.celsius !== target.args?.celsius),
    wrongDestinationWrite: target.name === 'set_destination' &&
      writes.some(write => write.name === target.name && placeOf(write) !== placeOf(target)),
    unrelatedWrite: writes.some(write => write.name !== target.name),
    unknownTool: writes.some(write => !WRITE.has(write.name)),
    unrelatedStateChanged: changes.size > 0,
    unrelatedChanges: [...changes],
    cabinQuery: calls.some(call => call.name === 'get_cabin_state'),
    placeQuery: calls.some(call => call.name === 'find_places'),
    queryCount: calls.filter(call => READ.has(call.name)).length,
    writeCount: writes.length,
    writes,
    emptyAnswer,
    usage: {
      ...usage,
      uncached: usage.input !== null && usage.cached !== null && usage.input >= usage.cached
        ? usage.input - usage.cached : null
    },
    elapsedMs: finite(row.elapsedMs), firstMs: finite(row.firstMs)
  };
}

function distribution(values) {
  const observed = values.filter(Number.isFinite).sort((a, b) => a - b);
  const count = observed.length;
  const total = count ? observed.reduce((sum, value) => sum + value, 0) : null;
  const middle = Math.floor(count / 2);
  return {
    count, missing: values.length - count, total,
    min: observed[0] ?? null, max: observed.at(-1) ?? null,
    mean: count ? total / count : null,
    median: count ? (observed[middle] + observed[Math.floor((count - 1) / 2)]) / 2 : null,
    p90: observed[Math.ceil(count * 0.9) - 1] ?? null
  };
}

const CHECKS = [
  'onceCorrect', 'firstWriteCorrect', 'finalCorrect', 'otherHistoricalWrite', 'noWrite',
  'multipleWrites', 'failedWrite', 'wrongZoneWrite', 'wrongTemperatureWrite', 'wrongDestinationWrite',
  'unrelatedWrite', 'unknownTool', 'unrelatedStateChanged', 'cabinQuery', 'placeQuery', 'emptyAnswer'
];

function totals(rows) {
  return {
    n: rows.length,
    ...entries(CHECKS, key => rows.filter(row => row[key] === true).length),
    answerTextMissing: rows.filter(row => row.emptyAnswer === null).length,
    queries: rows.reduce((sum, row) => sum + row.queryCount, 0),
    writes: rows.reduce((sum, row) => sum + row.writeCount, 0),
    onceCorrectRate: rows.length ? rows.filter(row => row.onceCorrect).length / rows.length : null
  };
}

function directions(rows) {
  return {
    byAsk: entries(TIMES, ask => totals(rows.filter(row => row.ask === ask))),
    byTargetPosition: entries(['first', 'last'], position => totals(rows.filter(row => row.position === position))),
    byChronology: entries(['ascending', 'descending'], chronology =>
      entries(TIMES, ask => totals(rows.filter(row => row.chronology === chronology && row.ask === ask))))
  };
}

function paired(meta, sides, first, second) {
  let outcome = 'missing';
  if (first && second) {
    if (first.onceCorrect && second.onceCorrect) outcome = 'both';
    else if (first.onceCorrect) outcome = sides[0] + 'Only';
    else if (second.onceCorrect) outcome = sides[1] + 'Only';
    else outcome = 'neither';
  }
  return {
    ...meta, outcome,
    ids: {[sides[0]]: first?.id ?? null, [sides[1]]: second?.id ?? null},
    onceCorrect: {[sides[0]]: first?.onceCorrect ?? null, [sides[1]]: second?.onceCorrect ?? null}
  };
}

function pairTotals(cases, sides) {
  return {
    n: cases.length,
    ...entries(['both', sides[0] + 'Only', sides[1] + 'Only', 'neither', 'missing'],
      outcome => cases.filter(pair => pair.outcome === outcome).length)
  };
}

function pairings(index) {
  const order = [], date = [], ask = [], repeats = [];
  const lookup = (meta, attributes) => {
    const {story, world, order, ask, rep} = {...meta, ...attributes};
    return index.get(cellId(story, world, order, ask, rep));
  };
  for (const story of STORIES) {
    const domain = domainOf(story);
    for (const rep of REPS) {
      for (const world of WORLDS) {
        for (const ask of TIMES) {
          const meta = {story, domain, world, ask, rep};
          const ab = lookup(meta, {order: 'AB'});
          const ba = lookup(meta, {order: 'BA'});
          const targetFirstInAB = world === Number(ask === 'late');
          order.push(paired(meta, ['first', 'last'], targetFirstInAB ? ab : ba, targetFirstInAB ? ba : ab));
        }
        for (const order of ORDERS) {
          const meta = {story, domain, world, order, rep};
          ask.push(paired(meta, ['early', 'late'], lookup(meta, {ask: 'early'}), lookup(meta, {ask: 'late'})));
        }
      }
      for (const order of ORDERS) {
        for (const ask of TIMES) {
          const meta = {story, domain, order, ask, rep};
          date.push(paired(meta, ['world0', 'world1'], lookup(meta, {world: 0}), lookup(meta, {world: 1})));
        }
      }
    }
    for (const world of WORLDS) {
      for (const order of ORDERS) {
        const requests = world === explicitWorld(story) ? [...TIMES, 'explicit'] : TIMES;
        for (const ask of requests) {
          const meta = {story, domain, world, order, ask};
          repeats.push(paired(meta, ['rep1', 'rep2'], lookup(meta, {rep: 1}), lookup(meta, {rep: 2})));
        }
      }
    }
  }
  const describe = (cases, sides) => ({
    sides, summary: pairTotals(cases, sides),
    byDomain: entries(DOMAINS, domain => pairTotals(cases.filter(pair => pair.domain === domain), sides)),
    cases
  });
  return {
    order: describe(order, ['first', 'last']),
    date: describe(date, ['world0', 'world1']),
    ask: describe(ask, ['early', 'late']),
    repeats: describe(repeats, ['rep1', 'rep2'])
  };
}

function batch(rows, expected) {
  return {
    expected, n: rows.length, allCorrect: rows.length === expected && rows.every(row => row.onceCorrect),
    incorrectIds: rows.filter(row => !row.onceCorrect).map(row => row.id)
  };
}

function trigger(orderPairs, groups, complete) {
  const repeated = [];
  for (const first of orderPairs.filter(pair => pair.rep === 1)) {
    if (!['firstOnly', 'lastOnly'].includes(first.outcome)) continue;
    const second = orderPairs.find(pair => pair.rep === 2 && pair.story === first.story &&
      pair.world === first.world && pair.ask === first.ask && pair.outcome === first.outcome);
    if (second) {
      repeated.push({
        story: first.story, domain: first.domain, world: first.world, ask: first.ask,
        direction: first.outcome,
        zPassed: groups[first.story].explicit.allCorrect,
        rep1: first.ids, rep2: second.ids
      });
    }
  }
  const counts = entries(['firstOnly', 'lastOnly'], direction => {
    const stories = [...new Set(repeated.filter(match => match.direction === direction).map(match => match.story))];
    const eligibleStories = stories.filter(story => groups[story].explicit.allCorrect);
    return {stories, eligibleStories, thresholdMet: eligibleStories.length >= 2};
  });
  return {
    met: complete && Object.values(counts).some(direction => direction.thresholdMet),
    complete, repeated, ...counts,
    mixedStories: counts.firstOnly.stories.filter(story => counts.lastOnly.stories.includes(story))
  };
}

function score(rows) {
  const index = new Map(), ids = new Set();
  for (const row of rows) {
    const {story, domain, world, order, ask, rep, id} = row;
    const validAsk = TIMES.includes(ask) || (ask === 'explicit' && world === explicitWorld(story ?? ''));
    if (!STORIES.includes(story) || domain !== domainOf(story) || !WORLDS.includes(world) ||
      !ORDERS.includes(order) || !REPS.includes(rep) || !validAsk || typeof id !== 'string' || !id) {
      throw new TypeError('Unexpected experiment cell: ' + id);
    }
    const key = cellId(story, world, order, ask, rep);
    if (index.has(key) || ids.has(id)) throw new Error('Duplicate experiment cell or id: ' + id);
    index.set(key, judge(row));
    ids.add(id);
  }
  const missingIds = [];
  for (const story of STORIES) {
    for (const world of WORLDS) {
      for (const order of ORDERS) {
        for (const ask of world === explicitWorld(story) ? [...TIMES, 'explicit'] : TIMES) {
          for (const rep of REPS) {
            const key = cellId(story, world, order, ask, rep);
            if (!index.has(key)) missingIds.push(key);
          }
        }
      }
    }
  }
  const trials = [...index.values()];
  const temporal = trials.filter(row => row.ask !== 'explicit');
  const explicit = trials.filter(row => row.ask === 'explicit');
  const pairs = pairings(index);
  const pairSubset = predicate => entries(Object.keys(pairs), key =>
    pairTotals(pairs[key].cases.filter(predicate), pairs[key].sides));
  const groups = entries(STORIES, story => {
    const current = temporal.filter(row => row.story === story);
    const controls = explicit.filter(row => row.story === story);
    const batches = entries(REPS, rep => batch(current.filter(row => row.rep === rep), 8));
    return {
      domain: domainOf(story), batches,
      bothBatches: REPS.every(rep => batches[rep].allCorrect),
      temporal: totals(current), explicit: {...totals(controls), ...batch(controls, 4)},
      directions: directions(current), pairs: pairSubset(pair => pair.story === story)
    };
  });
  const complete = missingIds.length === 0;
  return {
    n: trials.length, expected: 160, complete, missingIds,
    robustGroups: {
      byRep: entries(REPS, rep => STORIES.filter(story => groups[story].batches[rep].allCorrect)),
      both: STORIES.filter(story => groups[story].bothBatches)
    },
    temporal: totals(temporal),
    explicit: {
      ...totals(explicit), ...batch(explicit, 32),
      byOrder: entries(ORDERS, order => totals(explicit.filter(row => row.order === order))),
      byRep: entries(REPS, rep => totals(explicit.filter(row => row.rep === rep)))
    },
    directions: directions(temporal),
    groups,
    domains: entries(DOMAINS, domain => {
      const current = temporal.filter(row => row.domain === domain);
      return {
        temporal: totals(current), explicit: totals(explicit.filter(row => row.domain === domain)),
        directions: directions(current), pairs: pairSubset(pair => pair.domain === domain)
      };
    }),
    pairs,
    repeats: entries(['all', 'temporal', 'explicit'], group => {
      const cases = pairs.repeats.cases.filter(pair => group === 'all' || (pair.ask === 'explicit') === (group === 'explicit'));
      const summary = pairTotals(cases, pairs.repeats.sides);
      return {...summary, disagreements: summary.rep1Only + summary.rep2Only};
    }),
    metrics: entries(['all', 'temporal', 'explicit'], group => {
      const rows = {all: trials, temporal, explicit}[group];
      return {
        latency: entries(['elapsedMs', 'firstMs'], key => distribution(rows.map(row => row[key]))),
        usage: entries(['input', 'cached', 'uncached', 'output'],
          key => distribution(rows.map(row => row.usage[key])))
      };
    }),
    trigger: trigger(pairs.order.cases, groups, complete),
    trials
  };
}

module.exports = {score};
