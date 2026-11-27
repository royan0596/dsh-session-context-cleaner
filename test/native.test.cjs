const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { mkdir, mkdtemp } = require('node:fs/promises');
const { resolve, join } = require('node:path');
const { randomUUID } = require('node:crypto');
const { pathToFileURL } = require('node:url');

// No installed ASAR package is required by ordinary Node. The integration cases
// run only inside the installation's Electron runtime and only write fixtures.
const nativeOnly = { skip: !process.versions.electron || !process.env.DSH_INSTALL_DIR };
let loaded;
async function modules() {
  if (!loaded) {
    const r = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'));
    loaded = { r, ...r('@deepseek-ai/dsh-session'),
      context: await import(pathToFileURL(resolve(__dirname, '../context.js'))) };
  }
  return loaded;
}
function makeSource(Session, cwd = process.cwd(), estimateMessage) {
  const id = 'synthetic-same-session-' + randomUUID();
  const header = { version: 4, id, createdAt: 1700000000000, isSeeded: false, cwd, agentPreset: 'synthetic-test-preset' };
  const events = [], keys = [];
  const add = (type, data, surfaceOp) => events.push({ seq: events.length, time: 1700000000000 + events.length, type, data, ...(surfaceOp ? { surfaceOp } : {}) }) - 1;
  for (let turn = 1; turn <= 4; turn++) {
    keys.push(add('turn/start', { turn })); add('step/start', { turn, step: 1 });
    if (turn === 1) add('system/message', { turn, step: 1, message: { id: randomUUID(), role: 'system', content: [{ type: 'text', text: 'SYSTEM_HEAD_KEEP' }], source: { kind: 'system-prompt' } } }, 'append');
    const content = [{ type: 'text', text: 'QUESTION_' + turn }];
    if (turn === 2) content.push(
      { type: 'file', attachment: { attachmentId: 'native-synthetic-file', name: 'fixture.txt', bytes: 5 } },
      { type: 'image', attachment: { attachmentId: 'native-synthetic-image', mediaType: 'image/png', name: 'fixture.png', bytes: 16, width: 2, height: 2 }, offloaded: true },
    );
    add('user/message', { id: randomUUID(), role: 'user', content, source: { kind: 'user' } }, 'append');
    add('assistant/message', { turn, step: 1, stream: [], message: { id: randomUUID(), role: 'assistant', content: [
      { type: 'reasoning', text: 'HIDDEN_REASONING_' + turn }, { type: 'text', text: 'ANSWER_' + turn },
      { type: 'tool-call', id: 'test-call-' + turn, name: 'test_tool', arguments: '{}' },
    ], source: { kind: 'model', provider: 'test', model: 'test' } } }, 'append');
    add('tool/call', { turn, step: 1, callId: 'test-call-' + turn, name: 'test_tool', arguments: '{}' });
    add('tool/result', { turn, step: 1, message: { id: randomUUID(), role: 'tool', toolCallId: 'test-call-' + turn,
      content: [{ type: 'text', text: 'TOOL_RESULT_' + turn }], source: { kind: 'tool', callId: 'test-call-' + turn } } }, 'append');
    if (turn === 4) {
      const region = events.filter(event => event.surfaceOp === 'append' && event.type !== 'system/message').map(event => event.seq);
      if (estimateMessage) add('compaction/prune', { shadowedRange: { start: region[0], end: region.at(-1) }, shadowedSeqs: region,
        shadowedTokenCount: region.reduce((sum, seq) => sum + estimateMessage(events[seq].type === 'user/message' ? events[seq].data : events[seq].data.message), 0) });
      add('developer/message', { turn, step: 1, message: { id: randomUUID(), role: 'developer', content: [{ type: 'text', text: 'OLD_COMPACTION_SUMMARY_QUESTION_1' }], source: { kind: 'synthetic-compaction-summary' } } }, { op: 'replace', startSeq: region[0], endSeq: region.at(-1) });
      events.at(-1).sourceEventSeqs = region;
    }
    add('step/end', { turn, step: 1 }); add('turn/end', { turn, reason: { kind: 'completed' } });
  }
  const session = Session.create(id, events, header);
  return { session, keys, header };
}
const measurement = session => ({ nodes: [...session.surface.nodes].map(seq => ({ seq, heuristicTokens: seq + 1 })) });
function clean(context, session, selection, operationId = randomUUID()) {
  const input = { sessionId: session.id, cursor: session.seq - 1, selection, operationId };
  const plan = context.planCleanup(session, input, measurement(session));
  const appended = session.append(plan.batch);
  return { plan, input, appended };
}
const textOf = session => JSON.stringify(session.deriveMessages());
function assertClean(session, retained) {
  const text = textOf(session);
  assert.match(text, /SYSTEM_HEAD_KEEP/);
  for (let n = 1; n <= 4; n++) {
    assert.equal(text.includes('QUESTION_' + n), retained.includes(n), 'question ' + n);
    assert.equal(text.includes('ANSWER_' + n), retained.includes(n), 'answer ' + n);
  }
  for (const word of ['OLD_COMPACTION_SUMMARY', 'HIDDEN_REASONING_', 'TOOL_RESULT_', 'tool-call']) assert.equal(text.includes(word), false, word);
}

test('native experimental user checkpoint replacement outside a turn survives JSONL with custom source', nativeOnly, async () => {
  const { r, Session, context } = await modules();
  const { Context } = r('@deepseek-ai/cordis'); const backend = r('@deepseek-ai/dsh-session-persistence-jsonl');
  const base = resolve(__dirname, '../.cleaner-test-runs'); await mkdir(base, { recursive: true });
  const root = await mkdtemp(join(base, 'user-checkpoint-jsonl-'));
  const ctx = new Context(); const fiber = ctx.plugin(backend, { root, compression: 'none' }); await fiber.await();
  try {
    const persistence = ctx.get('sessionPersistence'); const { session, keys } = makeSource(Session, root);
    let handle = await persistence.create(session.header);
    try { await handle.append(session.snapshotEvents()); await handle.flush(); } finally { await handle.close(); }
    const offset = session.seq, region = [...session.surface.nodes].slice(1);
    const source = { kind: context.MARKER, version: 2, operationId: randomUUID(), fingerprint: 'synthetic-experiment', removedKeys: [keys[0]], hiddenRanges: [[keys[0], keys[1] - 1]], removed: 1, kept: 3 };
    session.append([
      ['compaction/prune', { shadowedRange: { start: region[0], end: region.at(-1) }, shadowedSeqs: region, shadowedTokenCount: 42 }],
      ['user/message', { id: 'scc2-checkpoint:' + source.operationId, role: 'user', content: [{ type: 'text', text: 'User: QUESTION_2\nAssistant: ANSWER_2' }, { type: 'file', attachment: { attachmentId: 'native-synthetic-file', name: 'fixture.txt', bytes: 5 } }], source }, { surfaceOp: { op: 'replace', startSeq: region[0], endSeq: region.at(-1) }, sourceEventSeqs: region }],
    ]);
    handle = await persistence.open(session.id, 'write');
    try { await handle.append(session.snapshotEvents(offset)); await handle.flush(); } finally { await handle.close(); }
    handle = await persistence.open(session.id, 'read');
    try {
      const raw = (await handle.read()).events; const restored = Session.create(session.id, raw, handle.header);
      assert.equal(restored.id, session.id); assert.deepEqual(raw.at(-1).data.source, source);
      assert.match(textOf(restored), /QUESTION_2/); assert.match(textOf(restored), /SYSTEM_HEAD_KEEP/);
      assert.equal(textOf(restored).includes('OLD_COMPACTION_SUMMARY'), false);
      console.log('EXPERIMENT PASS: outside-turn user/message replacement + custom source + compaction/prune JSONL roundtrip');
    } finally { await handle.close(); }
  } finally { await fiber.dispose(); }
});

test('native Session batch shadows complete region and retains only visible body/attachments under the same ID', nativeOnly, async () => {
  const { Session, context } = await modules(); const { session, keys } = makeSource(Session);
  const id = session.id, before = session.snapshotEvents(), head = session.surface.nodes[0], region = [...session.surface.nodes].slice(1);
  const { plan, appended } = clean(context, session, [keys[0], keys[2]]);
  assert.equal(session.id, id); assert.equal(session.header.id, id); assert.equal(session.surface.nodes[0], head);
  assert.equal(appended.length, plan.batch.length); assert.equal(plan.kept, 2); assert.equal(plan.removed, 2);
  const markerEvent = session.snapshotEvents().find(event => context.markerOf(event));
  assert.equal(markerEvent.type, 'user/message'); assert.ok(markerEvent.data.content.length > 0);
  assert.deepEqual(markerEvent.sourceEventSeqs, region);
  assert.deepEqual(markerEvent.surfaceOp, { op: 'replace', startSeq: region[0], endSeq: region.at(-1) });
  assert.deepEqual(context.markerOf(markerEvent), plan.marker);
  assertClean(session, [2, 4]);
  const user = session.deriveMessages().find(message => message.role === 'user');
  const file = user.content.find(block => block.type === 'file'), image = user.content.find(block => block.type === 'image');
  assert.equal(file.attachment.attachmentId, 'native-synthetic-file');
  assert.equal(image.attachment.attachmentId, 'native-synthetic-image'); assert.equal(image.offloaded, true);
  assert.equal(session.snapshotEvents().filter(event => event.type === 'turn/start').length, 4, 'driver turn counter is unchanged');
  assert.deepEqual(session.snapshotEvents().slice(0, before.length), before, 'append-only audit prefix survives intact');
  assert.match(JSON.stringify(session.snapshotEvents()), /QUESTION_1/);
});

test('native second clean removes cumulatively and never replays an already-deleted original', nativeOnly, async () => {
  const { Session, context } = await modules(); const { session, keys } = makeSource(Session);
  clean(context, session, [keys[0], keys[2]]); clean(context, session, [keys[1]]);
  assertClean(session, [4]);
  assert.deepEqual(context.visibleTurns(session.snapshotEvents()).turns.map(turn => turn.key), [keys[3]]);
  const state = context.cleanupState(session.snapshotEvents()); assert.deepEqual(state.removedKeys, [keys[0], keys[1], keys[2]]);
  assert.equal(session.deriveMessages().filter(message => message.role === 'user').length, 1);
  assert.equal(context.previewData(session.snapshotEvents()).turns.length, 1);
});

test('native all-selection preserves system and next prompt derives in the same conversation', nativeOnly, async () => {
  const { Session, context } = await modules(); const { session, keys } = makeSource(Session); const id = session.id;
  clean(context, session, keys); assertClean(session, []);
  assert.equal(context.visibleTurns(session.snapshotEvents()).turns.length, 0);
  session.append([
    ['turn/start', { turn: 5 }], ['step/start', { turn: 5, step: 1 }],
    ['user/message', { id: randomUUID(), role: 'user', content: [{ type: 'text', text: 'NEXT_SAME_SESSION_PROMPT' }], source: { kind: 'user' } }, { surfaceOp: 'append' }],
  ]);
  assert.equal(session.id, id); assert.match(textOf(session), /NEXT_SAME_SESSION_PROMPT/);
  assert.equal(textOf(session).includes('QUESTION_'), false);
});

test('native TokenMeter prices pruning from the exact old region and projects the replaced checkpoint', nativeOnly, async () => {
  const { r, Session, context } = await modules();
  const { Context } = r('@deepseek-ai/cordis');
  const { SessionProjectionRegistry } = r('@deepseek-ai/dsh-session-projection');
  const { TokenMeter } = r('@deepseek-ai/dsh-token-meter');
  const { estimateMessage } = r('@deepseek-ai/dsh-token-meter/estimate');
  const ctx = new Context();
  const registry = ctx.plugin(SessionProjectionRegistry); await registry.await();
  const meterFiber = ctx.plugin(TokenMeter, {}); await meterFiber.await();
  try {
    const { session, keys } = makeSource(Session, process.cwd(), estimateMessage);
    const meter = ctx.get('tokenMeter'), projections = ctx.get('sessionProjections');
    const prior = meter.measure(session); const region = new Set([...session.surface.nodes].slice(1));
    const expectedShadowPrice = prior.nodes.filter(node => region.has(node.seq)).reduce((sum, node) => sum + node.heuristicTokens, 0);
    const plan = context.planCleanup(session, { sessionId: session.id, cursor: session.seq - 1, selection: [keys[0], keys[2]], operationId: randomUUID() }, prior);
    assert.equal(plan.batch[0][1].shadowedTokenCount, expectedShadowPrice);
    session.append(plan.batch);
    const after = meter.measure(session);
    assert.deepEqual(after.nodes.map(node => node.seq), [...session.surface.nodes]);
    const checkpoint = session.snapshotEvents().at(-1), checkpointPrice = estimateMessage(checkpoint.data);
    const breakdown = projections.snapshot(session, ['contextBreakdown']).values.contextBreakdown;
    assert.equal(breakdown.messageTokens, checkpointPrice, 'bounded projection consumes adjacent prune price rather than keeping old compaction price');
    const expectedTotal = session.deriveMessages().reduce((sum, message) => sum + estimateMessage(message), 0);
    assert.equal(after.nodes.reduce((sum, node) => sum + node.heuristicTokens, 0), expectedTotal);
    assert.equal(after.nodes.find(node => node.seq === checkpoint.seq).heuristicTokens, checkpointPrice);
  } finally { await meterFiber.dispose(); await registry.dispose(); }
});

test('native same-ID JSONL flush/reopen preserves marker source, hidden ranges and next prompt', nativeOnly, async () => {
  const { r, Session, context } = await modules();
  const { Context } = r('@deepseek-ai/cordis'); const backend = r('@deepseek-ai/dsh-session-persistence-jsonl');
  const base = resolve(__dirname, '../.cleaner-test-runs'); await mkdir(base, { recursive: true });
  const root = await mkdtemp(join(base, 'same-session-jsonl-'));
  const ctx = new Context(); const fiber = ctx.plugin(backend, { root, compression: 'none' }); await fiber.await();
  try {
    const persistence = ctx.get('sessionPersistence'); assert.ok(persistence);
    const { session, keys } = makeSource(Session, root); const id = session.id;
    const original = session.snapshotEvents();
    let writer = await persistence.create(session.header);
    try { await writer.append(original); await writer.flush(); } finally { await writer.close(); }
    const start = session.seq; const { plan } = clean(context, session, [keys[0], keys[2]]);
    writer = await persistence.open(id, 'write');
    try { await writer.append(session.snapshotEvents(start)); await writer.flush(); } finally { await writer.close(); }
    let reader = await persistence.open(id, 'read'); let restored, raw;
    try { raw = (await reader.read()).events; restored = Session.create(id, raw, reader.header); } finally { await reader.close(); }
    assert.equal(restored.id, id); assert.deepEqual(raw.slice(0, original.length), original);
    assertClean(restored, [2, 4]);
    const durableMarker = raw.find(event => context.markerOf(event));
    assert.deepEqual(context.markerOf(durableMarker), plan.marker);
    assert.deepEqual(context.previewData(raw).hiddenRanges, plan.marker.hiddenRanges);
    assert.deepEqual(context.visibleTurns(raw).turns.map(turn => turn.key), [keys[1], keys[3]]);
    // Re-clean after a real persistence roundtrip. Deleted first/third exchanges
    // must remain gone even though their original events are still auditable.
    const nextStart = raw.length; clean(context, restored, [keys[1], keys[3]]);
    restored.append([
      ['turn/start', { turn: 5 }], ['step/start', { turn: 5, step: 1 }],
      ['user/message', { id: randomUUID(), role: 'user', content: [{ type: 'text', text: 'DURABLE_NEXT_PROMPT' }], source: { kind: 'user' } }, { surfaceOp: 'append' }],
    ]);
    writer = await persistence.open(id, 'write');
    try { await writer.append(restored.snapshotEvents(nextStart)); await writer.flush(); } finally { await writer.close(); }
    reader = await persistence.open(id, 'read');
    try {
      const reopened = Session.create(id, (await reader.read()).events, reader.header);
      assert.equal(reopened.id, id); assert.match(textOf(reopened), /DURABLE_NEXT_PROMPT/); assert.match(textOf(reopened), /SYSTEM_HEAD_KEEP/);
      assert.equal(textOf(reopened).includes('QUESTION_'), false);
      assert.equal(context.cleanupState(reopened.snapshotEvents()).removedKeys.length, 4);
    } finally { await reader.close(); }
    assert.equal((await persistence.list()).length, 1, 'cleanup never creates another durable session');
    console.log('Isolated same-session JSONL fixture:', root);
  } finally { await fiber.dispose(); }
});
