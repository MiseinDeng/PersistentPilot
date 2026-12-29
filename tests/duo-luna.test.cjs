'use strict';

const assert = require('node:assert/strict');
const {EventEmitter, once} = require('node:events');
const fs = require('node:fs');
const {createInterface} = require('node:readline');
const {PassThrough} = require('node:stream');
const {test} = require('node:test');
const {Luna} = require('../duo/luna.cjs');

const tool = {type: 'function', name: 'lookup', description: 'Read simulation data', deferLoading: false,
  inputSchema: {type: 'object', properties: {key: {type: 'string'}}, required: ['key'], additionalProperties: false}};

function fakeModel(t, {turn, interrupt, threadOverrides, ...settings} = {}) {
  const children = [];
  const model = new Luna({rpcMs: 500, turnMs: 1000, stopMs: 100, ...settings, spawnProcess(executable, flags, options) {
    const child = new EventEmitter();
    const childNo = children.length;
    child.requests = [];
    child.replies = [];
    child.options = {executable, flags, ...options};
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {
      if (child.killed) return false;
      child.killed = true;
      child.stdout.end();
      child.stderr.end();
      queueMicrotask(() => child.emit('close', null));
      return true;
    };
    child.send = message => child.stdout.write(JSON.stringify(message) + '\n');
    child.event = (method, params) => child.send({method, params});
    child.answer = (id, result) => child.send({id, result});
    child.finish = (p, status = 'completed', error) => child.event('turn/completed', {threadId: p.threadId,
      turn: {id: p.id, status, ...(error ? {error: {message: error}} : {})}});
    child.say = (p, text, phase = 'final_answer') => {
      child.event('item/agentMessage/delta', {threadId: p.threadId, turnId: p.id, delta: text});
      child.event('item/completed', {threadId: p.threadId, turnId: p.id, item: {type: 'agentMessage', phase, text}});
    };
    child.usage = (p, input, output, cached = 0) => child.event('thread/tokenUsage/updated', {threadId: p.threadId,
      turnId: p.id, tokenUsage: {total: {inputTokens: input, outputTokens: output, cachedInputTokens: cached},
        last: {inputTokens: 1, outputTokens: 1, cachedInputTokens: 0}}});
    let threadNo = 0;
    let turnNo = 0;
    createInterface({input: child.stdin}).on('line', line => {
      const request = JSON.parse(line);
      if (!request.method) {
        child.replies.push(request);
        return;
      }
      child.requests.push(request);
      const {id, method, params} = request;
      switch (method) {
        case 'initialize':
          child.answer(id, {userAgent: 'codex/1.2.3'});
          break;
        case 'thread/start':
          child.answer(id, {thread: {id: `thread-${childNo}-${++threadNo}`, ephemeral: true, turns: []}, model: 'gpt-6-luna',
            reasoningEffort: 'low', isolatedDynamicTools: true, instructionSources: [], sandbox: {type: 'readOnly'},
            approvalPolicy: 'never', ...threadOverrides});
          break;
        case 'turn/start': {
          const p = {...params, id: `turn-${childNo}-${++turnNo}`, ordinal: turnNo};
          child.event('turn/started', {threadId: p.threadId, turn: {id: p.id, status: 'inProgress'}});
          child.answer(id, {turn: {id: p.id, status: 'inProgress'}});
          if (turn) turn(child, p);
          else { child.say(p, '回应'); child.usage(p, 10, 2); child.finish(p); }
          break;
        }
        case 'turn/interrupt':
          child.answer(id, {});
          if (interrupt) interrupt(child, params);
          else child.finish({threadId: params.threadId, id: params.turnId}, 'interrupted');
          break;
        case 'thread/unsubscribe':
          child.answer(id, {status: 'unsubscribed'});
          break;
      }
    });
    children.push(child);
    return child;
  }});
  t.after(() => model.close());
  return {model, children};
}

const input = (overrides = {}) => ({role: 'main', instructions: '主角色说明', prompt: '第一轮输入', ...overrides});

test('starts isolated role threads, resumes one thread and counts all tool inference', async t => {
  const events = [];
  const calls = [];
  const {model, children} = fakeModel(t, {turn(child, p) {
    if (p.ordinal === 1) {
      child.usage(p, 50, 5, 11);
      const call = {threadId: p.threadId, turnId: p.id, callId: 'lookup-1', tool: 'lookup', arguments: {key: 'weather'}};
      child.send({id: 'call-1', method: 'item/tool/call', params: call});
      child.send({id: 'call-2', method: 'item/tool/call', params: call});
      child.event('item/completed', {threadId: p.threadId, turnId: p.id, item: {type: 'dynamicToolCall', id: 'lookup-1'}});
      child.event('item/completed', {threadId: p.threadId, turnId: p.id, item: {type: 'reasoning', text: 'INTERNAL-REASONING'}});
      child.say(p, '可见说明', 'commentary');
      child.say(p, '  虚构回应\n');
      child.usage(p, 116, 12, 48);
    } else {
      child.say(p, '回应');
      child.usage(p, p.ordinal === 2 ? 19 : 151, p.ordinal === 2 ? 4 : 18, p.ordinal === 2 ? 2 : 50);
    }
    child.finish(p);
  }});
  const invoke = (name, args) => { calls.push([name, args]); return {ok: true, forecast: '晴'}; };
  const mainIn = input({tools: [tool], invoke, onEvent: event => events.push(event)});
  const main = await model.generate(mainIn);
  const side = await model.generate(input({role: 'side', instructions: '副角色独立说明'}));
  await assert.rejects(model.generate({...mainIn, role: 'side', thread: main.thread}), {code: 'LUNA_ARGUMENT'});
  const follow = await model.generate({...mainIn, thread: main.thread, prompt: '承接上下文'});
  assert.equal(main.text, '  虚构回应\n');
  assert.deepEqual(main.usage, {input: 116, output: 12, cached: 48});
  assert.deepEqual(side.usage, {input: 19, output: 4, cached: 2});
  assert.deepEqual(follow.usage, {input: 35, output: 6, cached: 2});
  assert.equal(follow.thread, main.thread);
  assert.notEqual(side.thread, main.thread);
  assert.deepEqual(calls, [['lookup', {key: 'weather'}]]);
  assert.equal(main.meta.usageUpdates, 2);
  assert.equal(main.meta.toolCalls, 1);
  assert.equal(main.meta.messages.length, 2);
  assert.equal(typeof main.meta.firstTextAt, 'string');
  assert.ok(main.meta.started <= main.meta.firstTextAt && main.meta.firstTextAt <= main.meta.finished);
  assert.deepEqual(events.map(event => event.type), ['start', 'firstText', 'finish', 'start', 'firstText', 'finish']);
  assert.ok(!JSON.stringify({main, side, follow, events}).includes('INTERNAL-REASONING'));

  const [child] = children;
  const starts = child.requests.filter(request => request.method === 'thread/start');
  const launches = child.requests.filter(request => request.method === 'turn/start');
  const [{params: mainOptions}, {params: sideOptions}] = starts;
  assert.equal(starts.length, 2);
  assert.deepEqual(launches.map(request => request.params.threadId), [main.thread, side.thread, main.thread]);
  assert.deepEqual(launches[2].params.input, [{type: 'text', text: '承接上下文'}]);
  assert.deepEqual(fs.readdirSync(child.options.cwd), []);
  assert.equal(mainOptions.cwd, child.options.cwd);
  assert.equal(mainOptions.developerInstructions, '主角色说明');
  assert.equal(sideOptions.developerInstructions, '副角色独立说明');
  assert.deepEqual(mainOptions.dynamicTools, [tool]);
  assert.deepEqual(sideOptions.dynamicTools, []);
  assert.deepEqual(mainOptions.environments, []);
  assert.deepEqual(mainOptions.selectedCapabilityRoots, []);
  assert.equal(mainOptions.allowProviderModelFallback, false);
  assert.equal(mainOptions.isolatedDynamicTools, true);
  assert.equal(mainOptions.ephemeral, true);
  assert.equal(mainOptions.sandbox, 'read-only');
  assert.equal(mainOptions.approvalPolicy, 'never');
  assert.equal(mainOptions.config.project_doc_max_bytes, 0);
  assert.equal(mainOptions.config['memories.use_memories'], false);
  assert.equal(mainOptions.config['memories.generate_memories'], false);
  assert.equal(mainOptions.config['skills.include_instructions'], false);
  assert.equal(mainOptions.config.web_search, 'disabled');
  assert.deepEqual(child.options.flags.slice(0, 2), ['app-server', '--stdio']);
  assert.ok(!JSON.stringify({main, side, follow, events}).includes(child.options.cwd));
  assert.equal(child.replies.length, 2);
  assert.deepEqual(child.replies[0].result, child.replies[1].result);
  assert.deepEqual(JSON.parse(child.replies[0].result.contentItems[0].text), {ok: true, forecast: '晴'});
  await model.release(side.thread);
  await assert.rejects(model.generate(input({role: 'side', thread: side.thread})), {code: 'LUNA_STALE_THREAD'});
});

test('interrupts a canceled side turn and holds the single lane until terminal confirmation', async t => {
  const signal = new AbortController();
  const {model, children} = fakeModel(t, {turn(child, p) {
    if (p.ordinal === 2) return;
    child.say(p, '回应');
    child.usage(p, 10 * p.ordinal, 2 * p.ordinal);
    child.finish(p);
  }, interrupt(child, params) { child.emit('interrupted', params); }});
  const main = await model.generate(input());
  const [child] = children;
  const interrupted = once(child, 'interrupted');
  const side = model.generate(input({role: 'side', signal: signal.signal, onEvent: event => {
    if (event.type === 'start') signal.abort();
  }}));
  const [cancel] = await interrupted;
  assert.equal(cancel.threadId, 'thread-0-2');
  await assert.rejects(model.generate(input({thread: main.thread})), {code: 'LUNA_BUSY'});
  child.finish({threadId: cancel.threadId, id: cancel.turnId}, 'interrupted');
  await assert.rejects(side, {name: 'AbortError', hostReset: false});
  assert.ok(child.requests.some(req => req.method === 'thread/unsubscribe' && req.params.threadId === cancel.threadId));
  const next = await model.generate(input({thread: main.thread}));
  assert.equal(next.thread, main.thread);
  assert.equal(children.length, 1);
});

test('resets an unresponsive canceled host before starting a replacement', async t => {
  const signal = new AbortController();
  const {model, children} = fakeModel(t, {interruptMs: 20, interrupt() {}, turn(child, p) {
    if (p.ordinal === 2) return;
    child.say(p, '回应');
    child.finish(p);
  }});
  const first = await model.generate(input());
  assert.deepEqual(first.usage, {input: null, output: null, cached: null});
  assert.equal(first.meta.usageAvailable, false);
  const side = model.generate(input({role: 'side', signal: signal.signal, onEvent: event => {
    if (event.type === 'start') signal.abort();
  }}));
  await assert.rejects(side, {name: 'AbortError', hostReset: true});
  assert.ok(children[0].killed);
  assert.ok(!fs.existsSync(children[0].options.cwd));
  await assert.rejects(model.generate(input({thread: first.thread})), {code: 'LUNA_STALE_THREAD'});
  const recovered = await model.generate(input());
  assert.notEqual(recovered.thread, first.thread);
  assert.equal(children.length, 2);
});

test('rejects non-isolated threads before any model turn', async t => {
  const {model, children} = fakeModel(t, {threadOverrides: {instructionSources: ['private-path']}});
  await assert.rejects(model.generate(input()), {code: 'LUNA_ISOLATION', hostReset: true});
  assert.equal(children[0].requests.filter(req => req.method === 'turn/start').length, 0);
  assert.ok(children[0].killed);
});

test('denies foreign requests and does not replay calls after a model turn failure', async t => {
  const calls = [];
  const {model, children} = fakeModel(t, {turn(child, p) {
    child.send({id: 'allowed', method: 'item/tool/call', params: {threadId: p.threadId, turnId: p.id,
      callId: 'lookup-1', tool: 'lookup', arguments: {key: 'weather'}}});
    child.send({id: 'foreign', method: 'item/commandExecution/requestApproval', params: {threadId: p.threadId, turnId: p.id}});
  }});
  await assert.rejects(model.generate(input({tools: [tool], invoke(name) { calls.push(name); return {ok: true}; }})),
    {code: 'LUNA_PROTOCOL', hostReset: true});
  assert.deepEqual(calls, ['lookup']);
  assert.equal(children.length, 1);
  assert.equal(children[0].requests.filter(req => req.method === 'turn/start').length, 1);
  assert.equal(children[0].replies.find(reply => reply.id === 'foreign').error.code, -32601);
});
