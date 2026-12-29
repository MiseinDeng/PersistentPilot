'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {createInterface} = require('node:readline');
const {flags, options, verify, MODEL, EFFORT, timing} = require('./isolated.cjs');

const ZERO = Object.freeze({input: 0, output: 0, cached: 0});
const UNKNOWN = Object.freeze({input: null, output: null, cached: null});
const now = () => new Date().toISOString();
const fault = (code, message) => Object.assign(new Error(message), {code});
const aborted = () => Object.assign(new Error('Luna inference canceled'), {name: 'AbortError', code: 'ABORT_ERR'});

function diagnostic(message) {
  const text = String(message ?? '');
  if (/access.*denied|permission denied|os error 5\b/i.test(text)) return 'access denied';
  if (/\b401\b|unauthorized|sign.?in|login required/i.test(text)) return 'sign-in unavailable';
  if (/\b429\b|rate.limit/i.test(text)) return 'rate limited';
  if (/\b(?:50[0234])\b|server unavailable/i.test(text)) return 'service unavailable';
  if (/timed? ?out|timeout/i.test(text)) return 'timed out';
  if (/connection|sending request|routing discovery|dns|stream disconnected/i.test(text)) return 'connection failed';
  return 'request failed';
}

function cancelable(promise, signal) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const cancel = () => reject(aborted());
    signal.addEventListener('abort', cancel, {once: true});
    if (signal.aborted) cancel();
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel));
  });
}

class Transport {
  constructor({spawnProcess, rpcMs, stopMs}, onMessage, onFailure) {
    this.rpcMs = rpcMs;
    this.stopMs = stopMs;
    this.onFailure = onFailure;
    this.pending = new Map();
    this.seq = 0;
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lanxing-duo-'));
    try {
      this.child = spawnProcess(process.platform === 'win32' ? 'codex.exe' : 'codex', flags,
        {cwd: this.dir, stdio: 'pipe', windowsHide: true});
    } catch (error) {
      this.removeDirectory();
      throw fault('LUNA_TRANSPORT', `app-server could not start (${diagnostic(error.message)})`);
    }
    this.exited = new Promise(resolve => this.child.once('close', code => {
      this.didExit = true;
      this.fail(fault('LUNA_TRANSPORT', `app-server exited (${Number.isInteger(code) ? code : 'signal'})`));
      this.removeDirectory();
      resolve();
    }));
    this.child.on('error', error => this.fail(fault('LUNA_TRANSPORT',
      error.code === 'ENOENT' ? 'codex executable not found' : `app-server unavailable (${diagnostic(error.message)})`)));
    this.child.stdin.on('error', () => this.fail(fault('LUNA_TRANSPORT', 'app-server input closed')));
    this.child.stdout.on('error', () => this.fail(fault('LUNA_TRANSPORT', 'app-server output closed')));
    this.child.stderr.resume();
    createInterface({input: this.child.stdout, crlfDelay: Infinity}).on('line', line => {
      let message;
      try { message = JSON.parse(line); } catch { return; }
      if (!message || this.failed) return;
      if (message.id != null && !message.method) {
        this.pending.get(message.id)?.settle(message.error, message.result);
      } else {
        onMessage(message, this);
      }
    });
  }

  removeDirectory() {
    try { fs.rmdirSync(this.dir); } catch { /* The process has already stopped. */ }
  }

  fail(error) {
    if (this.failed) return;
    this.failed = error;
    for (const pending of this.pending.values()) pending.reject(error);
    this.onFailure(error, this);
  }

  send(message) {
    if (!this.failed) this.child.stdin.write(JSON.stringify(message) + '\n');
  }

  request(method, params, deadline = this.rpcMs) {
    if (this.failed) return Promise.reject(this.failed);
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const settle = (error, result) => {
        this.pending.delete(id);
        clearTimeout(timer);
        if (error) reject(error);
        else resolve(result);
      };
      const timer = setTimeout(() => settle(fault('LUNA_TRANSPORT_TIMEOUT', `${method} timed out`)), deadline);
      this.pending.set(id, {
        reject: settle,
        settle: (error, result) => settle(error && fault('LUNA_RPC', `${method}: ${diagnostic(error.message)}`), result)
      });
      this.send({id, method, params});
    });
  }

  async open() {
    const clientInfo = {name: 'lanxing_duo', title: 'Lanxing Duo', version: '1.0.0'};
    const reply = await this.request('initialize', {clientInfo, capabilities: {experimentalApi: true}});
    this.cli = reply?.userAgent?.match(/\d+\.\d+\.\d+(?:-alpha\.[\d.]+)?/)?.[0] ?? null;
    this.send({method: 'initialized', params: {}});
  }

  stop() {
    if (!this.stopping) this.stopping = this.stopProcess().finally(() => { this.stopping = null; });
    return this.stopping;
  }

  async stopProcess() {
    this.fail(fault('LUNA_TRANSPORT', 'app-server stopped'));
    if (this.didExit) return;
    this.child.stdin.end();
    try { this.child.kill(); } catch { /* Verify that the process exits below. */ }
    let timer;
    try {
      await Promise.race([this.exited, new Promise((_, reject) => {
        timer = setTimeout(() => reject(fault('LUNA_SHUTDOWN', 'app-server exit could not be confirmed')), this.stopMs);
      })]);
    } finally {
      clearTimeout(timer);
    }
  }
}

function tokenUsage(raw) {
  const usage = {input: raw?.inputTokens, output: raw?.outputTokens, cached: raw?.cachedInputTokens};
  return Object.values(usage).every(value => Number.isSafeInteger(value) && value >= 0) ? usage : null;
}

function subtract(total, previous) {
  if (!total || !previous) return {...UNKNOWN};
  const usage = {input: total.input - previous.input, output: total.output - previous.output, cached: total.cached - previous.cached};
  return Object.values(usage).every(value => value >= 0) ? usage : {...UNKNOWN};
}

function toolText(result) {
  return {success: result.ok === true, contentItems: [{type: 'inputText', text: JSON.stringify(result)}]};
}

class Luna {
  constructor({spawnProcess = spawn, rpcMs = timing.rpcMs, turnMs = timing.turnMs, interruptMs = 4000, stopMs = 4000} = {}) {
    this.settings = {spawnProcess, rpcMs, stopMs};
    this.turnMs = turnMs;
    this.interruptMs = interruptMs;
    this.threads = new Map();
    this.busy = false;
    this.closed = false;
  }

  async generate({role, thread = null, instructions, prompt, tools = [], invoke, signal, onEvent}) {
    if (this.closed) throw fault('LUNA_CLOSED', 'Luna is closed');
    if (this.busy) throw fault('LUNA_BUSY', 'Luna allows one active request');
    if (signal?.aborted) throw aborted();
    if (!['main', 'side'].includes(role) || typeof instructions !== 'string' || typeof prompt !== 'string' || !Array.isArray(tools)) {
      throw fault('LUNA_ARGUMENT', 'Luna requires a role, instructions, prompt and tool specs');
    }
    const names = new Set(tools.map(tool => tool?.name));
    if (names.size !== tools.length || [...names].some(name => typeof name !== 'string' || !name) ||
        tools.some(tool => tool.namespace != null) || (names.size && typeof invoke !== 'function')) {
      throw fault('LUNA_ARGUMENT', 'Luna requires unique, unnamespaced dynamic tool names and an invoke function');
    }
    const signature = JSON.stringify([instructions, tools]);
    let state = this.threads.get(thread);
    if (thread !== null && (!state || this.host?.failed)) {
      throw fault('LUNA_STALE_THREAD', 'Temporary Luna thread is unavailable. Open a new thread with thread: null.');
    }
    if (state && (state.role !== role || state.signature !== signature)) {
      throw fault('LUNA_ARGUMENT', 'Temporary Luna thread must keep its role, instructions and tools');
    }

    this.busy = true;
    try {
      await cancelable(this.open(), signal);
      if (!state) state = await cancelable(this.startThread({role, signature, instructions, tools, names}), signal);
      if (signal?.aborted) throw aborted();
      return await this.turn(state, {prompt, invoke, signal, onEvent});
    } catch (error) {
      const task = this.task;
      const canceled = signal?.aborted || error.name === 'AbortError';
      let hostReset = false;
      let cleanupCode;
      try {
        if (task?.completion && !this.host?.failed && (canceled || error.code === 'LUNA_TURN_FAILED')) {
          try { await this.releaseThread(state.id, this.interruptMs); }
          catch { hostReset = true; await this.stopHost(); }
        } else {
          hostReset = true;
          await this.stopHost();
        }
      } catch (cleanupError) {
        cleanupCode = cleanupError.code;
      }
      throw Object.assign(canceled ? aborted() : error, {hostReset}, cleanupCode ? {cleanupCode} : {});
    } finally {
      this.task = null;
      this.busy = false;
    }
  }

  async open() {
    if (this.host?.failed) await this.stopHost();
    if (this.host) return;
    if (this.closed) throw fault('LUNA_CLOSED', 'Luna is closed');
    this.host = new Transport(this.settings, (message, host) => this.receive(message, host), (error, host) => {
      if (this.host === host) {
        this.threads.clear();
        this.task?.reject(error);
      }
    });
    await this.host.open();
  }

  async startThread({role, signature, instructions, tools, names}) {
    const host = this.host;
    if (!host) throw fault('LUNA_CLOSED', 'app-server is closed');
    const reply = await host.request('thread/start', {...options, cwd: host.dir,
      developerInstructions: instructions, dynamicTools: tools});
    const id = reply?.thread?.id;
    const isolation = {
      model: reply?.model, reasoningEffort: reply?.reasoningEffort, isolatedDynamicTools: reply?.isolatedDynamicTools,
      instructionSourceCount: reply?.instructionSources?.length, ephemeral: reply?.thread?.ephemeral,
      sandbox: reply?.sandbox?.type, approvalPolicy: reply?.approvalPolicy, initialTurns: reply?.thread?.turns?.length,
      cli: host.cli
    };
    try { verify(isolation); } catch { throw fault('LUNA_ISOLATION', 'app-server did not confirm the configured thread isolation'); }
    if (typeof id !== 'string' || !id || this.threads.has(id)) throw fault('LUNA_PROTOCOL', 'Invalid temporary thread ID');
    if (host !== this.host || host.failed) throw fault('LUNA_TRANSPORT', 'Temporary thread closed during initialization');
    const state = {id, role, signature, names, isolation, total: ZERO, lastTurn: null};
    this.threads.set(id, state);
    return state;
  }

  emit(task, type, at, fields = {}) {
    try { task.onEvent?.({type, role: task.state.role, thread: task.state.id, turnId: task.turnId, at, ...fields}); }
    catch { /* The observer does not control inference or the transport. */ }
  }

  identify(task, id) {
    if (typeof id !== 'string' || !id || id === task.state.lastTurn || (task.turnId && id !== task.turnId)) return false;
    if (!task.turnId) {
      task.turnId = id;
      this.emit(task, 'start', task.started, {meta: {...task.state.isolation}});
      this.interrupt(task);
    }
    return true;
  }

  interrupt(task) {
    if (!task.canceled || !task.turnId || task.interrupted || task.completion) return;
    task.interrupted = true;
    this.host.request('turn/interrupt', {threadId: task.state.id, turnId: task.turnId}, this.interruptMs).catch(() => {});
  }

  allowCompletion(task) {
    if (task.completion && (task.launchConfirmed || task.canceled)) task.resolve(task.completion);
  }

  firstText(task) {
    if (task.firstTextAt !== null) return;
    task.firstTextAt = now();
    this.emit(task, 'firstText', task.firstTextAt);
  }

  handleCall(message, host, task) {
    const p = message.params ?? {};
    const valid = task && p.threadId === task.state.id && typeof p.callId === 'string' && p.callId &&
      message.method === 'item/tool/call' && p.namespace == null && task.state.names.has(p.tool) && this.identify(task, p.turnId);
    if (!valid) {
      host.send({id: message.id, error: {code: -32601, message: 'Only registered simulator tools are available'}});
      host.fail(fault('LUNA_PROTOCOL', 'app-server requested an unregistered action'));
      return;
    }
    if (task.canceled || task.completion) {
      host.send({id: message.id, result: toolText({ok: false, error: 'TURN_NOT_ACTIVE'})});
      return;
    }
    const invocation = JSON.stringify([p.tool, p.arguments]);
    const prior = task.calls.get(p.callId);
    if (prior && prior.invocation !== invocation) {
      host.send({id: message.id, error: {code: -32602, message: 'Simulator tool call ID was reused'}});
      host.fail(fault('LUNA_PROTOCOL', 'app-server reused a simulator tool call ID'));
      return;
    }
    let response = prior?.response;
    if (!response) {
      try {
        const args = p.arguments;
        const result = args && typeof args === 'object' && !Array.isArray(args)
          ? task.invoke(p.tool, args) : {ok: false, error: 'INVALID_TOOL_ARGUMENTS'};
        response = toolText(result && typeof result.ok === 'boolean' ? result : {ok: false, error: 'INVALID_TOOL_RESULT'});
      } catch {
        response = toolText({ok: false, error: 'SIMULATOR_TOOL_FAILED'});
      }
      task.calls.set(p.callId, {invocation, response});
    }
    host.send({id: message.id, result: response});
  }

  receive(message, host) {
    const task = this.task;
    if (message.id != null && message.method) return this.handleCall(message, host, task);
    const p = message.params ?? {};
    if (!task || p.threadId !== task.state.id) return;
    const id = p.turnId ?? p.turn?.id;
    if (id != null && !this.identify(task, id)) return;
    switch (message.method) {
      case 'thread/tokenUsage/updated':
        task.total = tokenUsage(p.tokenUsage?.total);
        task.usageUpdates++;
        break;
      case 'model/rerouted':
        host.fail(fault('LUNA_ISOLATION', 'app-server changed the configured model'));
        break;
      case 'item/agentMessage/delta':
        if (p.delta) this.firstText(task);
        break;
      case 'item/completed': {
        const item = p.item;
        if (item?.type === 'agentMessage' && typeof item.text === 'string') {
          if (item.text) this.firstText(task);
          task.messages.push({phase: item.phase ?? null, text: item.text});
        } else if (item?.type === 'dynamicToolCall' && task.calls.has(item.id)) {
          break;
        } else if (!['userMessage', 'reasoning'].includes(item?.type) && !task.canceled) {
          host.fail(fault('LUNA_PROTOCOL', 'app-server reported an unexpected item'));
        }
        break;
      }
      case 'turn/completed':
        if (!p.turn?.id || typeof p.turn.status !== 'string' || p.turn.id !== task.turnId) {
          host.fail(fault('LUNA_PROTOCOL', 'Turn completion does not identify a terminal turn'));
        } else {
          task.completion = p.turn;
          this.allowCompletion(task);
        }
        break;
    }
  }

  async turn(state, {prompt, invoke, signal, onEvent}) {
    const {promise, resolve, reject} = Promise.withResolvers();
    const begin = Date.now();
    const task = {state, invoke, onEvent, resolve, reject, started: new Date(begin).toISOString(), turnId: null,
      calls: new Map(), messages: [], firstTextAt: null, total: null, usageUpdates: 0};
    this.task = task;
    const cancel = () => {
      task.canceled = true;
      task.cancelTimer = setTimeout(() => reject(aborted()), this.interruptMs);
      this.interrupt(task);
      this.allowCompletion(task);
    };
    signal?.addEventListener('abort', cancel, {once: true});
    const timer = setTimeout(() => reject(fault('LUNA_TURN_TIMEOUT', 'Luna turn timed out')), this.turnMs);
    this.host.request('turn/start', {threadId: state.id, input: [{type: 'text', text: prompt}],
      model: MODEL, effort: EFFORT, environments: [], additionalContext: {}, summary: 'none'}).then(reply => {
      if (this.task !== task) return;
      if (!this.identify(task, reply?.turn?.id)) reject(fault('LUNA_PROTOCOL', 'app-server returned an unexpected turn ID'));
      task.launchConfirmed = true;
      this.allowCompletion(task);
    }, reject);
    try {
      const completion = await promise;
      if (task.canceled) throw aborted();
      if (completion.status !== 'completed') {
        throw fault('LUNA_TURN_FAILED', `Luna turn failed (${diagnostic(completion.error?.message)})`);
      }
      const usage = subtract(task.total, state.total);
      state.total = task.total;
      state.lastTurn = task.turnId;
      const answer = task.messages.findLast(message => message.phase === 'final_answer') ?? task.messages.at(-1);
      const meta = {...state.isolation, role: state.role, threadId: state.id, turnId: task.turnId, started: task.started,
        finished: now(), elapsedMs: Date.now() - begin, firstTextAt: task.firstTextAt, messages: task.messages,
        usageUpdates: task.usageUpdates, threadUsage: task.total, usageAvailable: usage.input !== null, toolCalls: task.calls.size};
      this.emit(task, 'finish', meta.finished, {usage: {...usage}, elapsedMs: meta.elapsedMs});
      return {thread: state.id, text: answer?.text ?? '', usage, meta};
    } finally {
      clearTimeout(timer);
      clearTimeout(task.cancelTimer);
      signal?.removeEventListener('abort', cancel);
    }
  }

  async releaseThread(thread, deadline) {
    if (!this.threads.delete(thread)) return;
    await this.host.request('thread/unsubscribe', {threadId: thread}, deadline);
  }

  async release(thread) {
    if (this.busy) throw fault('LUNA_BUSY', 'Luna allows one active request');
    this.busy = true;
    try { await this.releaseThread(thread, this.interruptMs); }
    catch (error) { await this.stopHost(); throw Object.assign(error, {hostReset: true}); }
    finally { this.busy = false; }
  }

  async stopHost() {
    const host = this.host;
    this.threads.clear();
    if (!host) return;
    await host.stop();
    if (this.host === host) this.host = null;
  }

  async close() {
    this.closed = true;
    await this.stopHost();
  }
}

module.exports = {Luna};
