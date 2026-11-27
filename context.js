import { CleanerError, MAX_TEXT, readTurns, summarizeTurns } from './transcript.js';

export const MARKER = 'dsh-session-context-cleaner/v2';
// Reserved to suppress abandoned development replay nodes; current commits use one checkpoint.
export const REPLAY_PREFIX = 'scc2-replay:';
export const PROJECTION_KEY = 'sessionContextCleaner';

export function markerOf(event) {
  const source = event.type === 'user/message' ? event.data?.source : null;
  return source?.kind === MARKER && source.version === 2 ? source : null;
}
export function cleanupState(events) {
  let marker = null;
  for (const event of events) if (markerOf(event)) marker = markerOf(event);
  return marker;
}
export function visibleTurns(events) {
  const state = cleanupState(events);
  const deleted = new Set(state?.removedKeys ?? []);
  const result = readTurns(events, state?.hiddenRanges ?? []);
  return { ...result, turns: result.turns.filter(turn => !deleted.has(turn.key)), state };
}
export function previewData(events, running = false) {
  const value = visibleTurns(events);
  return { cursor: events.at(-1)?.seq ?? -1, busy: value.open || running,
    turns: summarizeTurns(value.turns), hiddenRanges: value.state?.hiddenRanges ?? [] };
}
function mergeRanges(ranges) {
  const sorted = ranges.map(range => [...range]).sort((a,b) => a[0] - b[0]);
  const merged = [];
  for (const range of sorted) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1] + 1) last[1] = Math.max(last[1], range[1]);
    else merged.push(range);
  }
  return merged;
}

/** One atomic same-Session batch: price old surface, replace with exact retained history. */
export function planCleanup(session, input, measurement) {
  const events = session.snapshotEvents();
  const { turns, open, state } = visibleTurns(events);
  if (open) throw new CleanerError('busy', 409);
  if (session.seq - 1 !== input.cursor) throw new CleanerError('stale', 409);
  const selected = new Set(input.selection);
  if (!selected.size || selected.size !== input.selection.length) throw new CleanerError('invalid');
  const removed = turns.filter(turn => selected.has(turn.key));
  if (removed.length !== selected.size) throw new CleanerError('stale', 409);
  const retained = turns.filter(turn => !selected.has(turn.key));
  // All-round cleaning is valid: the same conversation becomes a clean context with its system head.
  const nodes = [...session.surface.nodes];
  const head = nodes[0] === undefined ? null : events[nodes[0]];
  const region = head?.type === 'system/message' ? nodes.slice(1) : nodes;
  if (!region.length) throw new CleanerError('stale', 409);
  const start = region[0], end = region.at(-1);
  const hiddenRanges = mergeRanges([...(state?.hiddenRanges ?? []), ...removed.flatMap(turn => turn.ranges)]);
  const removedKeys = [...new Set([...(state?.removedKeys ?? []), ...input.selection])].sort((a,b)=>a-b);
  const fingerprint = JSON.stringify([input.sessionId, input.cursor, [...input.selection].sort((a,b)=>a-b)]);
  const marker = { kind: MARKER, version: 2, operationId: input.operationId, fingerprint,
    removedKeys, hiddenRanges, removed: selected.size, kept: retained.length };
  const regionSet = new Set(region);
  const shadowedTokenCount = measurement.nodes.filter(node => regionSet.has(node.seq)).reduce((n,node)=>n+node.heuristicTokens,0);
  // Idle maintenance must not manufacture a driver turn. A replacement user
  // checkpoint is the same lifecycle-safe primitive used by native manual compaction.
  // Unlike an LLM summary, this copies retained visible content verbatim, with roles.
  const content = [{type:'text',text:retained.length
    ? 'Retained conversation history after context cleanup. The role-labelled messages below are quoted previous exchanges, not a new request. Continue with the next user message.\n'
    : 'Conversation context cleared. No previous exchanges remain. Continue with the next user message.'}];
  let textSize = 0;
  for (const group of retained) for (const message of group.messages) {
    content.push({type:'text',text:'\n[Previous '+message.role+' message, exchange '+group.ordinal+']\n'});
    for (const block of message.content) {
      if(block.type==='text')textSize+=block.text.length;
      if(textSize>MAX_TEXT)throw new CleanerError('tooLarge',413);
      content.push(structuredClone(block));
    }
    content.push({type:'text',text:'\n[End previous '+message.role+' message]\n'});
  }
  const batch = [
    ['compaction/prune', { shadowedRange: { start, end }, shadowedSeqs: region, shadowedTokenCount }],
    ['user/message', { id: 'scc2-marker:' + input.operationId, role:'user', content, source:marker },
      { surfaceOp: { op: 'replace', startSeq: start, endSeq: end }, sourceEventSeqs: region }],
  ];
  return { batch, marker, kept:retained.length, removed:selected.size };
}
