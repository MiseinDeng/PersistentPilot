'use strict';

const assert = require('node:assert/strict');

// All strings brought into the data file are prompts or fictional content.
// Fail closed if a field also looks like host or credential material.
const hostPatterns = [/[a-z]:[\\/]/iu, /\/(?:Users|home|mnt)\//iu,
  /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/u,
  /\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/iu,
  /\b(?:Bearer\s+[\w.-]{8,}|(?:sk-|ghp_|github_pat_|xox[baprs]-)[\w-]{12,})/u,
  /\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/iu,
  /(?:^|[^\p{L}\p{N}])(?:USERNAME|USERPROFILE|COMPUTERNAME|CODEX_HOME|SSH_AUTH_SOCK)\s*=/u];

function scalar(value, label) {
  if (typeof value === 'string') {
    assert(!hostPatterns.some(pattern => pattern.test(value)), `Host-like text in ${label}`);
  } else {
    assert(value === null || typeof value === 'boolean' || Number.isFinite(value), `Unexpected value in ${label}`);
  }
  return value;
}

function pick(object, keys, label) {
  assert(object && typeof object === 'object' && !Array.isArray(object), `Expected object in ${label}`);
  const fields = keys.filter(key => Object.hasOwn(object, key));
  return Object.fromEntries(fields.map(key => [key, scalar(object[key], `${label}.${key}`)]));
}

function row(value) {
  assert(Array.isArray(value) && value.length === 4);
  assert(Number.isSafeInteger(value[0]) && Number.isSafeInteger(value[1]));
  assert(['主驾', '澜行'].includes(value[2]) && typeof value[3] === 'string');
  return value.map(item => scalar(item, 'fictional history'));
}

const argFields = {read_history: ['from', 'to', 'contains'], set_destination: ['name'], set_temperature: ['celsius']};

function tool(value) {
  const base = pick(value, ['type', 'name', 'description'], 'tool');
  assert(Object.hasOwn(argFields, base.name) && base.type === 'function');
  const input = value.inputSchema;
  const properties = Object.fromEntries(argFields[base.name].map(key => [key,
    pick(input.properties[key], ['type', 'minimum', 'maximum', 'multipleOf', 'description'], 'tool property')]));
  assert(input.required.every(key => argFields[base.name].includes(key)));
  return {...base, inputSchema: {type: scalar(input.type, 'tool input type'), properties,
    required: input.required.slice(), additionalProperties: scalar(input.additionalProperties, 'tool additionalProperties')},
  deferLoading: scalar(value.deferLoading, 'tool deferLoading')};
}

function request(value) {
  assert(['main', 'side'].includes(value.role));
  assert(typeof value.instructions === 'string' && typeof value.prompt === 'string');
  return {role: value.role, instructions: scalar(value.instructions, 'instructions'), tools: value.tools.map(tool),
    prompt: scalar(value.prompt, 'prompt')};
}

function state(value) {
  if (value === null) return null;
  return {...pick(value, ['location', 'locationName', 'gear', 'speed', 'battery', 'weather', 'outside'], 'car'),
    climate: pick(value.climate, ['on', 'sync', 'left', 'right', 'actualLeft', 'actualRight', 'fan'], 'climate'),
    navigation: pick(value.navigation, ['destination', 'destinationName', 'remainingM', 'etaS', 'arrived'], 'navigation')};
}

function receipt(value) {
  const safe = pick(value, ['ok', 'error', 'message', 'more', 'ref', 'receipt'], 'simulator result');
  assert(typeof safe.ok === 'boolean');
  for (const key of ['ref', 'receipt']) if (Object.hasOwn(safe, key)) assert(/^e\d+$/u.test(safe[key]));
  if (Object.hasOwn(value, 'rows')) safe.rows = value.rows.map(row);
  if (Object.hasOwn(value, 'data')) {
    safe.data = pick(value.data, ['rev', 'left_c', 'right_c', 'fan', 'sync', 'on'], 'simulator result data');
  }
  return safe;
}

function call(value) {
  assert(Object.hasOwn(argFields, value.name));
  return {name: value.name, args: pick(value.args, argFields[value.name], 'tool arguments'),
    before: state(value.before), result: receipt(value.result), after: state(value.after)};
}

function trace(value) {
  return {start: state(value.start), calls: value.calls.map(call), end: state(value.end)};
}

function answer(value) {
  assert(typeof value.text === 'string');
  const usage = pick(value.usage, ['input', 'output', 'cached'], 'token usage');
  assert.deepEqual(Object.keys(usage), ['input', 'output', 'cached']);
  assert(Object.values(usage).every(n => n === null || (Number.isSafeInteger(n) && n >= 0)));
  const latency = pick(value, ['elapsedMs', 'firstTextMs'], 'relative timing');
  assert.deepEqual(Object.keys(latency), ['elapsedMs', 'firstTextMs']);
  assert(Object.values(latency).every(n => n === null || (Number.isFinite(n) && n >= 0)));
  return {text: scalar(value.text, 'final answer'), usage, ...latency};
}

function record(value) {
  return {request: request(value.request), answer: answer(value.answer), ...trace(value)};
}

module.exports = {scalar, row, pick, request, trace, record};
