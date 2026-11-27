import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import vm from 'node:vm';

// This is a hook/factory unit harness, not a DOM renderer or visual acceptance test.
const clientPath = new URL('../client.js', import.meta.url);
const source = readFileSync(clientPath, 'utf8');
const equalDeps = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

function unit(storage = new Map()) {
  let rendering;
  let Cleaner;
  const microtasks = [];
  const activeDefinitions = new Set();
  const registered = [];
  const bindings = new Map();
  const requests = [];
  const refreshed = [];
  const effects = [];
  let responder = payload => payload.action === 'preview'
    ? { ok: true, cursor: 10, busy: false, hiddenRanges: [], turns: [{ key: 0, number: 1, prompt: 'first', answer: 'reply', attachments: 0 }, { key: 6, number: 2, prompt: 'second', answer: 'reply', attachments: 0 }] }
    : { ok: true, sessionId: payload.sessionId, removed: 1, kept: 1, hiddenRanges: [[0, 5]] };
  const React = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) {
      const value = { type, props: props ?? {}, children };
      if (props?.ref && !props.ref.current) props.ref.current = { open: false, focus() {}, showModal() { this.open = true; }, close() { this.open = false; } };
      return value;
    },
    useState(init) {
      const owner = rendering, i = owner.cursor++;
      if (!owner.hooks[i]) owner.hooks[i] = { value: typeof init === 'function' ? init() : init };
      const cell = owner.hooks[i];
      return [cell.value, next => { cell.value = typeof next === 'function' ? next(cell.value) : next; owner.dirty = true; }];
    },
    useRef(init) { const owner = rendering, i = owner.cursor++; return (owner.hooks[i] ??= { current: init }); },
    useEffect(fn, deps) {
      const owner = rendering, i = owner.cursor++, before = owner.hooks[i];
      if (!before || !equalDeps(before.deps, deps)) {
        owner.pending.push(() => { before?.cleanup?.(); const cell = { deps, cleanup: fn() }; owner.hooks[i] = cell; });
      }
    },
    useMemo(fn) { rendering.cursor++; return fn(); },
    useSyncExternalStore(_subscribe, snapshot) { rendering.cursor++; return snapshot(); },
  };
  const ctx = {
    locale: {
      register() { return () => {}; }, subscribe() { return () => {}; }, getSnapshot() { return { active: 'zh', revision: 1 }; },
      bind() { return (key, params) => `${key}${params ? ':' + JSON.stringify(params) : ''}`; },
    },
    effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') effects.push(cleanup); return cleanup; },
    slots: {
      inject(name, fn) { assert.equal(name, 'conversation.input.left'); return fn(); },
      register(options, value) { assert.equal(options.id, 'session-context-cleaner'); Cleaner = value; return () => {}; },
    },
    uiConversation: { events: { register(def) { registered.push(def); activeDefinitions.add(def); return () => activeDefinitions.delete(def); } } },
    sessions: { binding(id) { return bindings.get(id); }, async refreshProjections(id) { refreshed.push(id); } },
  };
  let module;
  const context = vm.createContext({
    window: { __ModuleLoader__: { load(value) { module = value; } } },
    console, AbortController, URL, crypto: { randomUUID },
    sessionStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    document: { baseURI: 'http://localhost:11141/' },
    queueMicrotask(fn) { microtasks.push(fn); },
    async fetch(_url, options) { const payload = JSON.parse(options.body); requests.push(payload); return { json: async () => responder(payload) }; },
  });
  vm.runInContext(source, context, { filename: clientPath.pathname });
  const plugin = module.factory(name => { assert.equal(name, 'react'); return React; });
  plugin.apply(ctx);
  function feed(id, events) {
    const listeners = new Set();
    let entries = events.map(event => ({ type: 'event', event }));
    const state = {
      subscriptions: 0, unsubscriptions: 0,
      eventSource: { getSnapshot: () => ({ entries }), subscribe(fn) { state.subscriptions++; listeners.add(fn); return () => { if (listeners.delete(fn)) state.unsubscriptions++; }; } },
      publish(next) { entries = next.map(event => ({ type: 'event', event })); for (const fn of [...listeners]) fn(); },
      get listeners() { return listeners.size; },
    };
    bindings.set(id, state); return state;
  }
  function mount(id, projection = { hiddenRanges: [] }) {
    const owner = { cursor: 0, hooks: [], pending: [], dirty: true, tree: null, projection, id };
    owner.render = () => {
      owner.cursor = 0; owner.pending = []; rendering = owner; owner.dirty = false;
      owner.tree = Cleaner({ sessionId: id, useProjection(name) { assert.equal(name, 'sessionContextCleaner'); return owner.projection; } });
      rendering = undefined; for (const fn of owner.pending) fn(); return owner.tree;
    };
    owner.unmount = () => { for (const cell of owner.hooks) cell?.cleanup?.(); };
    owner.render(); return owner;
  }
  function flush() { while (microtasks.length) microtasks.shift()(); }
  async function settle(owner) { for (let i = 0; i < 8; i++) { await Promise.resolve(); if (owner.dirty) owner.render(); flush(); } }
  return { ctx, feed, mount, flush, settle, activeDefinitions, registered, requests, refreshed, setResponder(fn) { responder = fn; }, dispose() { for (const fn of effects.reverse()) fn(); flush(); } };
}
function message(seq, type = 'user/message', extras = {}) {
  const value = { id: 'visible-' + seq, role: type === 'user/message' ? 'user' : 'assistant', content: [{ type: 'text', text: 'synthetic' }], source: { kind: type === 'user/message' ? 'user' : 'model' }, ...extras };
  return { seq, time: 1700000000000 + seq, type, data: type === 'user/message' ? value : { turn: 1, step: 1, message: value } };
}
function walk(tree, predicate) {
  if (Array.isArray(tree)) return tree.flatMap(x => walk(x, predicate));
  if (!tree || typeof tree !== 'object') return [];
  return [...predicate(tree) ? [tree] : [], ...walk(tree.children, predicate)];
}
const button = (owner, label) => walk(owner.tree, node => node.type === 'button' && node.children.some(value => value === label))[0];

test('Client filter exclusively owns selected event identities on chat only', () => {
  const u = unit(), selected = message(4), retained = message(5), sameSeqOtherSession = message(4);
  const a = u.feed('A', [selected, retained]), b = u.feed('B', [sameSeqOtherSession]);
  const ma = u.mount('A', { hiddenRanges: [[4, 4]] }), mb = u.mount('B'); u.flush();
  assert.equal(u.activeDefinitions.size, 1);
  const def = [...u.activeDefinitions][0];
  assert.equal(def.target, 'chat'); assert.deepEqual(JSON.parse(JSON.stringify(def.match(selected))), { id: '4', role: 'start', exclusive: true });
  assert.equal(def.match(retained), null); assert.equal(def.match(sameSeqOtherSession), null);
  assert.equal(def.match({ ...selected }), null, 'sequence alone must not suppress a different event object');
  assert.equal(def.start(), null); assert.equal(def.update(), null); assert.equal(def.buildViewNode(), null);
  ma.unmount(); mb.unmount(); u.flush(); assert.equal(a.listeners + b.listeners, 0); assert.equal(u.activeDefinitions.size, 0); u.dispose();
});

test('replay IDs and cleaner-source markers are hidden; unrelated future messages survive', () => {
  const u = unit(), ordinary = message(1), replay = message(2, 'assistant/message', { id: 'scc2-replay:op:2' }), marker = message(3, 'assistant/message', { source: { kind: 'dsh-session-context-cleaner/v2' } });
  const f = u.feed('A', [ordinary, replay, marker]), mounted = u.mount('A'); u.flush();
  let def = [...u.activeDefinitions][0]; assert.ok(def.match(replay)); assert.ok(def.match(marker)); assert.equal(def.match(ordinary), null);
  const next = message(4), newReplay = message(5, 'user/message', { id: 'scc2-replay:op:5' }); f.publish([ordinary, replay, marker, next, newReplay]); u.flush();
  def = [...u.activeDefinitions][0]; assert.ok(def.match(newReplay)); assert.equal(def.match(next), null);
  mounted.unmount(); u.flush(); u.dispose();
});

test('duplicate mounts share one subscription and never install double exclusive claims', () => {
  const u = unit(), e = message(1); const f = u.feed('A', [e]);
  const one = u.mount('A', { hiddenRanges: [[1, 1]] }), two = u.mount('A', { hiddenRanges: [[1, 1]] }); u.flush();
  assert.equal(f.subscriptions, 1); assert.equal(u.activeDefinitions.size, 1);
  one.unmount(); u.flush(); assert.equal(f.listeners, 1); assert.equal([...u.activeDefinitions].filter(def => def.match(e)).length, 1);
  two.unmount(); u.flush(); assert.equal(f.listeners, 0); assert.equal(f.unsubscriptions, 1); assert.equal(u.activeDefinitions.size, 0); u.dispose();
});

test('updated projections retire old definitions and plugin disposal releases event claims', () => {
  const u = unit(), first = message(1), second = message(2); const f = u.feed('A', [first, second]);
  const m = u.mount('A', { hiddenRanges: [[1, 1]] }); u.flush(); const old = [...u.activeDefinitions][0];
  m.projection = { hiddenRanges: [[2, 2]] }; m.render(); u.flush();
  assert.equal(old.match(first), null); const fresh = [...u.activeDefinitions][0]; assert.equal(fresh.match(first), null); assert.ok(fresh.match(second));
  u.dispose(); assert.equal(f.listeners, 0); assert.equal(fresh.match(second), null); assert.equal(u.activeDefinitions.size, 0);
  // A queued refresh after disposal cannot re-register a filter.
  f.publish([first, second]); u.flush(); assert.equal(u.activeDefinitions.size, 0); m.unmount();
});

test('UI sends clean rather than create and stays on the same session without navigation', async () => {
  const u = unit(); u.feed('A', [message(0), message(6)]); const m = u.mount('A');
  button(m, 'entry').props.onClick(); await u.settle(m);
  assert.equal(u.requests[0].action, 'preview');
  const checkbox = walk(m.tree, node => node.type === 'input' && node.props.type === 'checkbox')[0]; assert.ok(checkbox); checkbox.props.onChange(); m.render();
  button(m, 'review').props.onClick(); m.render();
  await button(m, 'clean').props.onClick(); await u.settle(m);
  assert.equal(u.requests.length, 2); const request = u.requests[1]; assert.equal(request.action, 'clean'); assert.equal(request.sessionId, 'A'); assert.deepEqual(request.selection, [0]); assert.match(request.operationId, /^[a-f0-9-]{36}$/);
  assert.deepEqual(u.refreshed, ['A']); assert.ok(button(m, 'continue'));
  assert.doesNotMatch(source, /uiWorkspace|openSession\s*\(|action\s*:\s*['"]create['"]/);
  m.unmount(); u.dispose();
});

for (const outcome of ['network', 'writeFailed']) test(`uncertain ${outcome} result reopens with the original cursor, selection and operation ID`, async () => {
  const storage = new Map(), u = unit(storage); u.feed('A', [message(0), message(6)]); const m = u.mount('A');
  button(m, 'entry').props.onClick(); await u.settle(m);
  walk(m.tree, node => node.type === 'input' && node.props.type === 'checkbox')[0].props.onChange(); m.render();
  button(m, 'review').props.onClick(); m.render();
  u.setResponder(() => { if (outcome === 'network') throw new Error('synthetic disconnect'); return { ok: false, error: 'writeFailed' }; });
  await button(m, 'clean').props.onClick(); await u.settle(m); const original = u.requests[1];
  assert.ok(storage.has('scc2-pending:A'));
  const stored = JSON.parse(storage.get('scc2-pending:A')); assert.deepEqual(Object.keys(stored).sort(), ['cursor', 'operationId', 'selection']);
  assert.deepEqual(stored, { cursor: original.cursor, selection: original.selection, operationId: original.operationId });
  m.unmount(); u.dispose();
  // A new factory simulates page reload: only metadata survives in sessionStorage.
  const recovered = unit(storage); recovered.feed('A', [message(0), message(6)]); const again = recovered.mount('A');
  button(again, 'entry').props.onClick(); await recovered.settle(again);
  assert.equal(recovered.requests.length, 0, 'recovery must not replace the original cursor with a fresh preview');
  assert.ok(button(again, 'clean'));
  recovered.setResponder(() => ({ ok: false, error: 'busy' }));
  await button(again, 'clean').props.onClick(); await recovered.settle(again);
  assert.deepEqual(recovered.requests[0], original); assert.equal(storage.has('scc2-pending:A'), true, 'busy can mean the uncertain original request is still committing');
  again.unmount(); recovered.dispose();
  const final = unit(storage); final.feed('A', [message(0), message(6)]); const last = final.mount('A');
  button(last, 'entry').props.onClick(); await final.settle(last); assert.equal(final.requests.length, 0);
  await button(last, 'clean').props.onClick(); await final.settle(last);
  assert.deepEqual(final.requests[0], original); assert.equal(storage.has('scc2-pending:A'), false); assert.ok(button(last, 'continue'));
  last.unmount(); final.dispose();
});

// Native ASAR sources are read only under Electron, then TS types are stripped into
// an in-memory CommonJS loader. The installed assembler, including requireState and
// exclusive-claim resolution, is exercised unchanged; no profile or real log is used.
function nativeAssembler() {
  const r = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'));
  const root = resolve(process.env.DSH_INSTALL_DIR, '../dsh-client-ui-conversation/src/client/conversation/assembler.ts');
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const mod = { exports: {} }; cache.set(file, mod);
    let code = stripTypeScriptTypes(readFileSync(file, 'utf8'), { mode: 'transform', sourceMap: false });
    // Type-only named imports can reduce to side-effect imports during stripping.
    code = code.replace(/import\s*['"]@deepseek-ai\/dsh-api-session-controller\/client['"];?/g, '');
    code = code.replace(/import\s*\{([\s\S]*?)\}\s*from\s*['"]([^'"]+)['"];?/g, (_all, names, name) => `const {${names.replace(/\bas\b/g, ':')}} = require(${JSON.stringify(name)});`);
    const names = [...code.matchAll(/export\s+(?:class|function|const|let)\s+([A-Za-z_$][\w$]*)/g)].map(match => match[1]);
    code = code.replace(/\bexport\s+(?=(?:class|function|const|let)\b)/g, '');
    code += `\nObject.assign(module.exports,{${names.join(',')}});`;
    vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: file })(name => {
      if (name.startsWith('.')) return load(resolve(dirname(file), name));
      // GroupStore is imported by the native assembler, but no grouped target is
      // activated here. This dev-only browser package is absent in the ASAR.
      if (name === '@deepseek-ai/dsh-client-store') return { createSnapshotStore() { throw new Error('Unexpected grouped-store activation in ungrouped assembler test'); }, notifySubscribers(listeners) { for (const listener of listeners) listener(); } };
      return r(name);
    }, mod, mod.exports);
    return mod.exports;
  }
  return load(root).ConversationNodeAssembler;
}

test('native ConversationNodeAssembler accepts null state and suppresses only chat target', {
  skip: !process.versions.electron || !process.env.DSH_INSTALL_DIR,
}, () => {
  const Assembler = nativeAssembler(), u = unit(), hidden = message(1), retained = message(2);
  u.feed('A', [hidden, retained]); const m = u.mount('A', { hiddenRanges: [[1, 1]] }); u.flush(); const filter = [...u.activeDefinitions][0];
  const normal = target => ({ kind: 'visible:' + target, target, match: event => ({ id: String(event.seq), role: 'start' }), start: (_ctx, match) => match.event.seq, update: ctx => ctx.state, buildViewNode: ctx => ({ target, kind: 'synthetic', key: ctx.key, seq: ctx.state }) });
  const definitionList = [normal('chat'), normal('audit'), filter];
  const views = ['chat', 'audit'].map(target => ({ target, create() { let current = []; return { empty: [], replace({ nodes }) { return current = [...nodes]; }, apply({ upserts }) { const next = new Map(current.map(x => [x.key, x])); for (const x of upserts) next.set(x.key, x); return current = [...next.values()]; } }; } }));
  const a = new Assembler({ entries: () => definitionList, fallbackEntry: () => undefined }, { entries: () => views });
  a.activateTarget('chat'); a.activateTarget('audit');
  assert.doesNotThrow(() => { a.replaceWindow([hidden, retained].map(event => ({ type: 'event', event })), false); a.flush(); });
  assert.deepEqual(a.get('chat').map(node => node.seq), [2]); assert.deepEqual(a.get('audit').map(node => node.seq), [1, 2]);
  m.unmount(); u.dispose();
});
