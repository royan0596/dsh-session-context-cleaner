import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { apply, cleanerProjection } from '../index.js';
import { MARKER, cleanupState, markerOf, planCleanup, previewData, visibleTurns } from '../context.js';

// All fixtures are synthetic. This suite deliberately uses no installed DSH packages,
// so ordinary `node --test` runs the Host boundary and planning tests too.
function fixture({ compact = true } = {}) {
  const events = [];
  const keys = [];
  const add = (type, data, surfaceOp, sourceEventSeqs) => {
    const event = { seq: events.length, time: 1700000000000 + events.length, type, data,
      ...(surfaceOp ? { surfaceOp } : {}), ...(sourceEventSeqs ? { sourceEventSeqs } : {}) };
    events.push(event); return event.seq;
  };
  for (let turn = 1; turn <= 4; turn++) {
    keys.push(add('turn/start', { turn }));
    add('step/start', { turn, step: 1 });
    if (turn === 1) add('system/message', { turn, step: 1, message: {
      id: randomUUID(), role: 'system', content: [{ type: 'text', text: 'SYSTEM_HEAD_KEEP' }], source: { kind: 'system-prompt' },
    } }, 'append');
    const content = [{ type: 'text', text: `QUESTION_${turn}` }];
    if (turn === 2) content.push(
      { type: 'file', attachment: { attachmentId: 'synthetic-file', name: 'fixture.txt', bytes: 5 } },
      { type: 'image', attachment: { attachmentId: 'synthetic-image', mediaType: 'image/png', name: 'fixture.png', bytes: 16, width: 2, height: 2 }, offloaded: true },
    );
    add('user/message', { id: randomUUID(), role: 'user', content, source: { kind: 'user' } }, 'append');
    add('assistant/message', { turn, step: 1, stream: [], message: {
      id: randomUUID(), role: 'assistant', content: [
        { type: 'reasoning', text: `HIDDEN_REASONING_${turn}` },
        { type: 'text', text: `ANSWER_${turn}` },
        { type: 'tool-call', id: `call-${turn}`, name: 'test_tool', arguments: '{}' },
      ], source: { kind: 'model', provider: 'test', model: 'test' },
    } }, 'append');
    add('tool/call', { turn, step: 1, callId: `call-${turn}`, name: 'test_tool', arguments: '{}' });
    add('tool/result', { turn, step: 1, message: { id: randomUUID(), role: 'tool', toolCallId: `call-${turn}`,
      content: [{ type: 'text', text: `TOOL_RESULT_${turn}` }], source: { kind: 'tool', callId: `call-${turn}` } } }, 'append');
    add('step/end', { turn, step: 1 });
    add('turn/end', { turn, reason: { kind: 'completed' } });
  }
  if (compact) {
    const region = events.filter(event => event.surfaceOp === 'append' && event.type !== 'system/message').map(event => event.seq);
    add('developer/message', { turn: 4, step: 1, message: { id: randomUUID(), role: 'developer', content: [{ type: 'text', text: 'OLD_COMPACTION_SUMMARY_QUESTION_1' }],
      source: { kind: 'test-compaction-summary' } } }, { op: 'replace', startSeq: region[0], endSeq: region.at(-1) }, region);
  }
  return { events, keys };
}
function foldNodes(events) {
  const nodes = [];
  for (const event of events) {
    if (event.surfaceOp === 'append') nodes.push(event.seq);
    else if (event.surfaceOp?.op === 'replace') {
      const start = nodes.indexOf(event.surfaceOp.startSeq), end = nodes.indexOf(event.surfaceOp.endSeq);
      assert.ok(start >= 0 && end >= start, 'replacement targets current ordered surface nodes');
      nodes.splice(start, end - start + 1, event.seq);
    }
  }
  return nodes;
}
class TestSession {
  constructor(events, id = 'synthetic-source', header = {}) {
    this.events = structuredClone(events); this.id = id;
    this.header = { version: 4, id, createdAt: 1700000000000, cwd: process.cwd(), isSeeded: false, ...header };
    this.appendCalls = 0;
  }
  get seq() { return this.events.length; }
  get surface() { return { nodes: foldNodes(this.events) }; }
  snapshotEvents() { return this.events.slice(); }
  append(batch) {
    this.appendCalls++;
    for (const [type, data, meta = {}] of batch) this.events.push({ seq: this.events.length, time: 1700001000000 + this.events.length, type, data: structuredClone(data), ...structuredClone(meta) });
    return this.events;
  }
  deriveMessages() { return this.surface.nodes.map(seq => this.events[seq]).map(event => event.type === 'user/message' ? event.data : event.data.message); }
}
const measure = session => ({ nodes: session.surface.nodes.map(seq => ({ seq, heuristicTokens: seq + 1 })) });
const inputFor = (session, selection, extra = {}) => ({ action: 'clean', sessionId: session.id, cursor: session.seq - 1, selection, operationId: randomUUID(), ...extra });
function clean(session, selection, extra = {}) {
  const input = inputFor(session, selection, extra);
  const plan = planCleanup(session, input, measure(session)); session.append(plan.batch);
  return { input, plan };
}
function modelText(session) { return JSON.stringify(session.deriveMessages()); }

async function harness(options = {}) {
  const source = fixture();
  const session = new TestSession(source.events, 'synthetic-source', options.subagent ? { origin: 'subagent' } : {});
  let route, tool, definition;
  const logs = [], disposed = [], flushes = [];
  let status = options.running ? 'running' : 'idle';
  const state = { flushFail: options.flushFail ?? false, noFlush: options.noFlush ?? false, hold: options.hold ?? null };
  const sessions = { async flush(value) {
    assert.equal(value, session); flushes.push(value.seq);
    if (state.flushFail) throw Error('synthetic flush failure');
    return !state.noFlush;
  } };
  const tokenMeter = { measure };
  // The real loop injects sessions but not tokenMeter; do not invent that dependency.
  const agentContext = { sessions };
  Object.defineProperty(agentContext, 'tokenMeter', { get() { throw Error('cannot get property "tokenMeter" without inject'); } });
  const agent = { id: session.id, session, ctx: agentContext,
    async runMaintenance(fn) {
      if (status === 'running') throw Error('synthetic admission refusal');
      status = 'running';
      try { if (state.hold) await state.hold; return await fn(new AbortController().signal); }
      finally { status = 'idle'; }
    },
  };
  const ctx = {
    sessionProjections: { async register(value) { definition = value; return { dispose() {} }; } },
    agents: { get() { return { status }; } },
    sessionController: { async resolveAgent(id) { assert.equal(id, session.id); if (options.notFound) return { error: { code: 'SESSION_NOT_FOUND' } }; return { agent }; } },
    sessionQuery: { async observeSession(id) { assert.equal(id, session.id); return { header: session.header, events: session.snapshotEvents(), cursor: session.seq - 1, [Symbol.dispose]() { disposed.push(true); } }; } },
    connection: { fetch: { register(value) { route = value; return () => {}; } } },
    sessions, tokenMeter,
    logger: { warn(...args) { logs.push(args); } },
    get(name) { return name === 'tools' ? { register(value) { tool = value; return () => {}; } } : undefined; },
    effect(fn) { return fn(); },
  };
  await apply(ctx);
  assert.equal(definition, cleanerProjection);
  return { source, session, state, flushes, logs, disposed, agent, tool,
    input(selection, extra = {}) { return inputFor(session, selection, extra); },
    async call(value, headers = {}) {
      const res = await route.fetch(new Request('http://localhost' + route.path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(value) }));
      return { httpStatus: res.status, ...await res.json() };
    },
  };
}

test('same-session cleanup shadows the whole old region, preserves system and replays retained visible roles', () => {
  const { events, keys } = fixture(); const session = new TestSession(events); const before = JSON.stringify(session.events);
  const oldNodes = session.surface.nodes, head = oldNodes[0], region = oldNodes.slice(1);
  const input = inputFor(session, [keys[0], keys[2]]);
  const plan = planCleanup(session, input, measure(session));
  assert.equal(JSON.stringify(session.events), before, 'planning itself is pure');
  assert.equal(plan.kept, 2); assert.equal(plan.removed, 2);
  assert.equal(plan.batch[0][0], 'compaction/prune');
  assert.deepEqual(plan.batch[0][1].shadowedSeqs, region);
  assert.equal(plan.batch[0][1].shadowedTokenCount, region.reduce((sum, seq) => sum + seq + 1, 0));
  const replacement = plan.batch[1];
  assert.equal(replacement[0], 'user/message'); assert.ok(replacement[1].content.length > 0);
  assert.equal(replacement[1].source.kind, MARKER);
  assert.deepEqual(replacement[2], { surfaceOp: { op: 'replace', startSeq: region[0], endSeq: region.at(-1) }, sourceEventSeqs: region });
  session.append(plan.batch);
  assert.equal(session.id, input.sessionId); assert.equal(session.surface.nodes[0], head);
  const text = modelText(session);
  for (const value of ['SYSTEM_HEAD_KEEP', 'QUESTION_2', 'ANSWER_2', 'QUESTION_4', 'ANSWER_4', 'synthetic-file', 'synthetic-image']) assert.ok(text.includes(value), value);
  for (const value of ['QUESTION_1', 'ANSWER_1', 'QUESTION_3', 'ANSWER_3', 'OLD_COMPACTION_SUMMARY', 'HIDDEN_REASONING_', 'TOOL_RESULT_', 'tool-call']) assert.equal(text.includes(value), false, value);
  assert.equal(JSON.stringify(session.events.slice(0, events.length)), before, 'original append history remains intact for audit');
  assert.match(JSON.stringify(session.events), /QUESTION_1/);
  const checkpoint = session.events.find(event => markerOf(event));
  assert.equal(checkpoint.type, 'user/message');
  assert.match(JSON.stringify(checkpoint.data.content), /Previous user message/);
  assert.match(JSON.stringify(checkpoint.data.content), /Previous assistant message/);
  const attachments = checkpoint.data.content.filter(block => block.type !== 'text');
  assert.deepEqual(attachments, visibleTurns(events).turns[1].messages[0].content.filter(block => block.type !== 'text'));
  assert.equal(session.events.filter(event => event.type === 'turn/start').length, 4, 'maintenance does not invent a driver turn');
});

test('second cleanup never revives previously removed rounds or duplicates synthetic replay', () => {
  const { events, keys } = fixture(); const session = new TestSession(events);
  clean(session, [keys[0], keys[2]]);
  assert.deepEqual(visibleTurns(session.events).turns.map(turn => turn.key), [keys[1], keys[3]]);
  clean(session, [keys[1]]);
  assert.deepEqual(visibleTurns(session.events).turns.map(turn => turn.key), [keys[3]]);
  assert.equal(cleanupState(session.events).kept, 1);
  const text = modelText(session);
  assert.match(text, /QUESTION_4/);
  for (const n of [1, 2, 3]) assert.equal(text.includes(`QUESTION_${n}`), false);
  assert.equal(session.deriveMessages().filter(message => message.role === 'user').length, 1);
  const preview = previewData(session.events);
  assert.equal(preview.turns.length, 1); assert.equal(preview.turns[0].key, keys[3]);
  assert.deepEqual(preview.hiddenRanges, cleanupState(session.events).hiddenRanges);
});

test('assistant-only retry after deleting the latest original belongs to the preceding retained exchange', () => {
  const { events, keys } = fixture(); const session = new TestSession(events);
  clean(session, [keys[3]]);
  session.append([
    ['turn/start', { turn: 5 }], ['step/start', { turn: 5, step: 1 }],
    ['assistant/message', { turn: 5, step: 1, stream: [], message: { id: randomUUID(), role: 'assistant', content: [{ type: 'text', text: 'NEW_ASSISTANT_ONLY_RETRY' }], source: { kind: 'model', provider: 'test', model: 'test' } } }, { surfaceOp: 'append' }],
    ['step/end', { turn: 5, step: 1 }], ['turn/end', { turn: 5, reason: { kind: 'completed' } }],
  ]);
  const turns = visibleTurns(session.events).turns;
  assert.deepEqual(turns.map(turn => turn.key), keys.slice(0, 3));
  assert.match(JSON.stringify(turns.at(-1).messages), /NEW_ASSISTANT_ONLY_RETRY/);
  assert.equal(previewData(session.events).turns.at(-1).answer.includes('NEW_ASSISTANT_ONLY_RETRY'), true);
  clean(session, [keys[0]]);
  assert.match(modelText(session), /NEW_ASSISTANT_ONLY_RETRY/); assert.equal(modelText(session).includes('QUESTION_4'), false);
});

test('all-round cleanup retains system head and accepts the next same-session prompt', () => {
  const { events, keys } = fixture(); const session = new TestSession(events);
  clean(session, keys);
  const messages = session.deriveMessages();
  assert.equal(messages.filter(message => message.role === 'system').length, 1);
  assert.equal(messages.filter(message => message.role === 'user').length, 1, 'a cleared checkpoint remains as the single replacement node');
  assert.match(JSON.stringify(messages), /No previous exchanges remain/);
  assert.deepEqual(visibleTurns(session.events).turns, []);
  session.append([
    ['turn/start', { turn: 5 }], ['step/start', { turn: 5, step: 1 }],
    ['user/message', { id: randomUUID(), role: 'user', content: [{ type: 'text', text: 'NEXT_PROMPT' }], source: { kind: 'user' } }, { surfaceOp: 'append' }],
  ]);
  assert.match(modelText(session), /NEXT_PROMPT/); assert.match(modelText(session), /SYSTEM_HEAD_KEEP/);
  assert.equal(modelText(session).includes('QUESTION_'), false);
});

test('planning refuses stale, duplicate/unknown selection and open turns without any append', () => {
  const { events, keys } = fixture(); const session = new TestSession(events); const before = JSON.stringify(session.events);
  assert.throws(() => planCleanup(session, inputFor(session, [keys[0]], { cursor: 0 }), measure(session)), /stale/);
  for (const selection of [[], [keys[0], keys[0]]]) assert.throws(() => planCleanup(session, inputFor(session, selection), measure(session)), /invalid/);
  assert.throws(() => planCleanup(session, inputFor(session, [99999]), measure(session)), /stale/);
  assert.equal(JSON.stringify(session.events), before);
  session.append([['turn/start', { turn: 5 }]]);
  assert.throws(() => planCleanup(session, inputFor(session, [keys[0]]), measure(session)), /busy/);
});

test('marker classification and cleanup projection persist complete visibility state', () => {
  const { events, keys } = fixture(); const session = new TestSession(events);
  const { input, plan } = clean(session, [keys[0], keys[2]]);
  const event = session.events.find(value => markerOf(value));
  assert.deepEqual(markerOf(event), plan.marker); assert.equal(markerOf({ type: 'developer/message', data: { message: event.data } }), null);
  assert.equal(markerOf({ ...event, data: { ...event.data, source: { ...plan.marker, version: 1 } } }), null);
  assert.equal(plan.marker.operationId, input.operationId);
  let state = cleanerProjection.init(session.header, 0);
  for (const value of session.events) state = cleanerProjection.apply(state, value);
  assert.deepEqual(state, { hiddenRanges: plan.marker.hiddenRanges, removedKeys: plan.marker.removedKeys });
  assert.deepEqual(cleanerProjection.wire.viewSchema.parse(state), state);
  const preview = previewData(session.events, true); assert.equal(preview.busy, true); assert.equal(preview.cursor, session.seq - 1);
});

test('Host preview is read-only and disposes the observation lease', async () => {
  const h = await harness(); const before = h.session.seq;
  const value = await h.call({ action: 'preview', sessionId: h.session.id });
  assert.equal(value.ok, true); assert.equal(value.turns.length, 4); assert.equal(value.cursor, before - 1);
  assert.equal(h.session.seq, before); assert.equal(h.flushes.length, 0); assert.equal(h.disposed.length, 1);
});

test('Host clean uses its own declared tokenMeter instead of the loop context', async () => {
  const h = await harness();
  assert.throws(() => h.agent.ctx.tokenMeter, /without inject/);
  const value = await h.call(h.input([h.source.keys[0]]));
  assert.equal(value.ok, true); assert.equal(value.contextUpdated, true);
  assert.equal(h.session.appendCalls, 1); assert.equal(h.flushes.length, 1); assert.deepEqual(h.logs, []);
});

test('Host clean is a same-ID atomic batch and replaying its operation ID is idempotent', async () => {
  const h = await harness(); const input = h.input([h.source.keys[0], h.source.keys[2]]);
  const first = await h.call(input); assert.equal(first.ok, true); assert.equal(first.sessionId, h.session.id); assert.equal(first.contextUpdated, true);
  assert.equal(h.session.appendCalls, 1); const seq = h.session.seq;
  const second = await h.call(input); assert.deepEqual(second, first); assert.equal(h.session.seq, seq); assert.equal(h.session.appendCalls, 1);
  assert.equal(h.flushes.length, 2, 'idempotent retry reasserts durability');
  const conflict = await h.call({ ...input, selection: [h.source.keys[1]] });
  assert.equal(conflict.error, 'invalid'); assert.equal(conflict.httpStatus, 409); assert.equal(h.session.seq, seq);
});

test('retrying an older operation after a newer clean returns the newest visibility ranges', async () => {
  const h = await harness(); const a = h.input([h.source.keys[0]]);
  const first = await h.call(a); assert.equal(first.ok, true);
  const b = h.input([h.source.keys[1]]); const second = await h.call(b); assert.equal(second.ok, true);
  const seq = h.session.seq, batches = h.session.appendCalls;
  const retryA = await h.call(a); assert.equal(retryA.ok, true);
  assert.equal(retryA.removed, first.removed); assert.equal(retryA.kept, first.kept, 'operation receipt counts remain stable');
  assert.deepEqual(retryA.hiddenRanges, second.hiddenRanges, 'visible projection never rolls back to the older receipt');
  assert.equal(h.session.seq, seq); assert.equal(h.session.appendCalls, batches);
});

test('Host flush failure reports committed and same-operation retry flushes without duplicate batch', async () => {
  const h = await harness({ flushFail: true }); const input = h.input([h.source.keys[0]]);
  const first = await h.call(input);
  assert.equal(first.error, 'writeFailed'); assert.equal(first.httpStatus, 500); assert.equal(first.committed, true); assert.equal(first.sessionId, h.session.id);
  const seq = h.session.seq; assert.equal(h.session.appendCalls, 1); assert.equal(modelText(h.session).includes('QUESTION_1'), false);
  h.state.flushFail = false;
  const retry = await h.call(input); assert.equal(retry.ok, true); assert.equal(retry.contextUpdated, true);
  assert.equal(h.session.seq, seq); assert.equal(h.session.appendCalls, 1); assert.equal(h.flushes.length, 2);
});

test('Host requires an actual persistence flush listener', async () => {
  const h = await harness({ noFlush: true }); const input = h.input([h.source.keys[0]]);
  const first = await h.call(input); assert.equal(first.error, 'writeFailed'); assert.equal(first.committed, true);
  h.state.noFlush = false; assert.equal((await h.call(input)).ok, true); assert.equal(h.session.appendCalls, 1);
});

test('Host stale, busy, missing source and subagent errors preserve history', async () => {
  const h = await harness(); const before = h.session.seq;
  assert.equal((await h.call(h.input([h.source.keys[0]], { cursor: 0 }))).error, 'stale');
  const busy = await harness({ running: true }); assert.equal((await busy.call(busy.input([busy.source.keys[0]]))).error, 'busy');
  const missing = await harness({ notFound: true }); assert.equal((await missing.call(missing.input([missing.source.keys[0]]))).error, 'notFound');
  const sub = await harness({ subagent: true }); assert.equal((await sub.call(sub.input([sub.source.keys[0]]))).error, 'unsupported');
  assert.equal(h.session.seq, before); assert.equal(h.session.appendCalls + busy.session.appendCalls + missing.session.appendCalls + sub.session.appendCalls, 0);
});

test('Host rejects a simultaneous request during maintenance', async () => {
  let release; const hold = new Promise(resolve => { release = resolve; });
  const h = await harness({ hold }); const input = h.input([h.source.keys[0]]);
  const first = h.call(input);
  // Observe actual admission rather than relying on an arbitrary timer.
  await new Promise(resolve => queueMicrotask(resolve));
  const second = await h.call(input); assert.equal(second.error, 'busy');
  release(); assert.equal((await first).ok, true); assert.equal(h.session.appendCalls, 1);
});

test('Host request validation, same-origin boundary and agent tool share the operation', async () => {
  const h = await harness();
  assert.equal((await h.call({ action: 'create', sessionId: h.session.id })).error, 'invalid');
  assert.equal((await h.call(h.input([h.source.keys[0]], { operationId: 'invalid' }))).error, 'invalid');
  assert.equal((await h.call(h.input([h.source.keys[0], h.source.keys[0]]))).error, 'invalid');
  for (const site of ['same-site', 'cross-site']) assert.equal((await h.call({ action: 'preview', sessionId: h.session.id }, { 'sec-fetch-site': site })).httpStatus, 403);
  const value = await h.tool.execute({ action: 'clean', cursor: h.session.seq - 1, selection: h.source.keys, operationId: randomUUID() }, { signal: new AbortController().signal, agent: h.agent });
  assert.equal(value.ok, true); assert.equal(value.sessionId, h.session.id); assert.equal(value.kept, 0); assert.equal(value.removed, 4);
});
