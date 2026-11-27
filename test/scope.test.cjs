const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { join, resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');

// ASAR-aware Electron only. All Sessions/Contexts below are newly constructed,
// memory-only synthetic fixtures: no profile, user Session, or model endpoint.
const nativeOnly = { skip: !process.versions.electron || !process.env.DSH_INSTALL_DIR };

function seed() {
  const events = [], keys = [];
  const add = (type, data, surfaceOp) => events.push({
    seq: events.length, time: 1700000000000 + events.length, type, data,
    ...(surfaceOp ? { surfaceOp } : {}),
  });
  for (let turn = 1; turn <= 2; turn++) {
    keys.push(events.length);
    add('turn/start', { turn });
    add('step/start', { turn, step: 1 });
    if (turn === 1) add('system/message', { turn, step: 1, message: {
      id: randomUUID(), role: 'system', content: [{ type: 'text', text: 'SCOPE_SYSTEM_KEEP' }],
      source: { kind: 'system-prompt' },
    } }, 'append');
    add('user/message', { id: randomUUID(), role: 'user',
      content: [{ type: 'text', text: 'SCOPE_QUESTION_' + turn }], source: { kind: 'user' },
    }, 'append');
    add('assistant/message', { turn, step: 1, stream: [], message: {
      id: randomUUID(), role: 'assistant', content: [{ type: 'text', text: 'SCOPE_ANSWER_' + turn }],
      source: { kind: 'model', provider: 'synthetic', model: 'synthetic' },
    } }, 'append');
    add('step/end', { turn, step: 1 });
    add('turn/end', { turn, reason: { kind: 'completed' } });
  }
  return { events, keys };
}

test('installed real AgentLoop maintenance rejects the old dependency context; fixed plugin cleans and flushes same Agent without an LLM request', nativeOnly, async () => {
  const r = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'));
  const { Context } = r('@deepseek-ai/cordis');
  const { SessionStore } = r('@deepseek-ai/dsh-session');
  const { SessionProjectionRegistry } = r('@deepseek-ai/dsh-session-projection');
  const { AgentRegistry } = r('@deepseek-ai/dsh-agent');
  const { TokenMeter } = r('@deepseek-ai/dsh-token-meter');
  const { AgentLoop } = r('@deepseek-ai/dsh-agent-loop');
  const plugin = await import(pathToFileURL(resolve(__dirname, '../index.js')));
  const { planCleanup, cleanupState } = await import(pathToFileURL(resolve(__dirname, '../context.js')));
  const root = new Context();
  const fibers = [], releases = [], flushes = [], modelRequests = [];
  let handle, route;
  const noModel = (...args) => { modelRequests.push(args); throw new Error('Unexpected model request in maintenance'); };
  // Only transport/unused model boundaries are doubles. Dependency resolution,
  // SessionStore, projection registry, token meter, AgentRegistry, AgentLoop,
  // ReactLoopAgent construction, scope, and runMaintenance are installed code.
  releases.push(root.provide('llm', { generate: noModel, prepare: noModel, stream: noModel,
    imageRequestPricing() {}, fileRequestText() { return ''; } }));
  releases.push(root.provide('systemPrompt', { variable() { return () => {}; } }));
  releases.push(root.provide('tools', { register() { return () => {}; } }));
  releases.push(root.provide('connection', { fetch: { register(value) { route = value; return () => { route = undefined; }; } } }));
  releases.push(root.provide('sessionController', { async resolveAgent(id) {
    assert.equal(id, handle.agent.id); return { agent: handle.agent };
  } }));
  releases.push(root.provide('sessionQuery', { async observeSession() { throw new Error('This test never reads persisted history'); } }));
  async function mount(value, config) { const fiber = root.plugin(value, config); fibers.push(fiber); await fiber.await(); return fiber; }
  try {
    await mount(SessionStore);
    await mount(SessionProjectionRegistry);
    await mount(AgentRegistry);
    await mount(TokenMeter, {});
    await mount(AgentLoop, { agents: [], maxParallelToolCalls: 1 });
    const source = seed();
    const id = 'synthetic-scope-regression-' + randomUUID();
    handle = await root.get('agents').create({ sessionId: id, seed: source.events,
      meta: { cwd: process.cwd() }, agentOptions: { provider: 'synthetic', model: 'synthetic' } });
    const agent = handle.agent, session = agent.session;
    assert.equal(agent.constructor.name, 'ReactLoopAgent', 'factory constructs the installed concrete Agent');
    assert.equal(typeof agent.ctx.get, 'function', 'public runtime Agent.ctx is present');
    assert.equal(agent.status, 'idle');
    const before = session.snapshotEvents(), beforeSeq = session.seq;
    const input = { action: 'clean', sessionId: id, cursor: beforeSeq - 1,
      selection: [source.keys[0]], operationId: randomUUID() };

    // Reproduce exactly the previous production access under the REAL driver's
    // maintenance claim. The singleton exists but this loop scope never injects it.
    assert.ok(root.get('tokenMeter'));
    await assert.rejects(agent.runMaintenance(async signal => {
      signal.throwIfAborted();
      assert.equal(agent.status, 'idle', 'real maintenance keeps public status idle');
      const plan = planCleanup(session, input, agent.ctx.tokenMeter.measure(session));
      session.append(plan.batch);
    }), /cannot get property "tokenMeter" without inject/);
    assert.equal(session.seq, beforeSeq, 'old path throws before any append');
    assert.deepEqual(session.snapshotEvents(), before);
    assert.equal(agent.status, 'idle', 'real runMaintenance releases its claim after rejection');
    await agent.whenIdle();

    // A real SessionStore.flush dispatches this awaited synthetic durability
    // listener through its stored carrier. No disk/profile writer is mounted.
    const durable = [];
    releases.push(root.on('session/flush', async value => {
      assert.equal(value, session);
      flushes.push(value.seq);
      durable.splice(0, durable.length, ...structuredClone(value.snapshotEvents()));
    }));
    await mount(plugin);
    assert.ok(route, 'fixed production plugin registers its route on a real injected Context');
    const response = await route.fetch(new Request('http://localhost' + route.path, {
      method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
      body: JSON.stringify(input),
    }));
    const result = await response.json();
    assert.equal(response.status, 200, JSON.stringify(result));
    assert.equal(result.ok, true);
    assert.equal(result.sessionId, id);
    assert.equal(result.removed, 1);
    assert.equal(result.kept, 1);
    assert.equal(result.contextUpdated, true);
    assert.equal(agent, handle.agent);
    assert.equal(root.get('agents').get(id), agent);
    assert.equal(root.get('sessions').get(id), session);
    assert.equal(session.id, id);
    assert.equal(session.header.id, id);
    assert.equal(session.seq, beforeSeq + 2, 'only the native prune/checkpoint batch is appended');
    assert.deepEqual(session.snapshotEvents().slice(0, beforeSeq), before);
    assert.deepEqual(flushes, [session.seq], 'real flush checkpoint is awaited exactly once');
    assert.deepEqual(durable, session.snapshotEvents(), 'checkpoint listener observes the committed batch');
    assert.equal(cleanupState(durable).operationId, input.operationId);
    const modelContext = JSON.stringify(session.deriveMessages());
    assert.match(modelContext, /SCOPE_SYSTEM_KEEP/);
    assert.match(modelContext, /SCOPE_QUESTION_2/);
    assert.match(modelContext, /SCOPE_ANSWER_2/);
    assert.equal(modelContext.includes('SCOPE_QUESTION_1'), false);
    assert.equal(modelContext.includes('SCOPE_ANSWER_1'), false);
    assert.equal(session.snapshotEvents().filter(event => event.type === 'turn/start').length, 2);
    assert.deepEqual(modelRequests, [], 'maintenance neither prepares nor calls a model');
    assert.equal(agent.status, 'idle');
    await agent.whenIdle();
  } finally {
    await handle?.dispose();
    for (const fiber of fibers.reverse()) await fiber.dispose();
    for (const release of releases.reverse()) await release();
  }
});
