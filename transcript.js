// Read append-origin visible exchanges; persistent cleanup markers live in context.js.
export const MAX_TURNS = 4000;
export const MAX_EVENTS = 250_000;
export const MAX_TEXT = 20_000_000;

export class CleanerError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

function supported(block) {
  return (block?.type === 'text' && typeof block.text === 'string') ||
    ((block?.type === 'image' || block?.type === 'file') &&
      typeof block.attachment?.attachmentId === 'string');
}

/** Return only append-origin, human-visible messages, grouped by closed turn. */
export function readTurns(events, hiddenRanges = []) {
  if (events.length > MAX_EVENTS) throw new CleanerError('tooLarge', 413);
  const turns = [];
  let current = null;
  let titleTime = 0;
  for (const event of events) {
    if (event.type === 'turn/start') {
      current = { key: event.seq, ordinal: event.data.turn, time: event.time, messages: [], ranges: [], hasUser: false };
    } else if (current && event.type === 'turn/end' && event.data.turn === current.ordinal) {
      current.ranges.push([current.key, event.seq]);
      current.reason = event.data.reason?.kind === 'completed' ? { kind: 'completed' } : { kind: 'interrupted' };
      if (hiddenRanges.some(([a,b]) => current.key >= a && current.key <= b)) { current = null; continue; }
      if (current.hasUser || (!turns.length && current.messages.length)) {
        if (turns.length >= MAX_TURNS) throw new CleanerError('tooLarge', 413);
        turns.push(current);
      } else if (turns.length) {
        // A retry/continuation without a new human prompt belongs to the preceding question.
        // With no preceding retained prompt, visible assistant-only history is its own selectable group.
        for (const message of current.messages) turns.at(-1).messages.push(message);
        turns.at(-1).ranges.push(...current.ranges);
      }
      titleTime = event.time;
      current = null;
    } else if (current && event.surfaceOp === 'append') {
      const user = event.type === 'user/message' && event.data.source?.kind === 'user';
      const reply = event.type === 'assistant/message' && event.data.turn === current.ordinal;
      if (!user && !reply) continue;
      const message = user ? event.data : event.data.message;
      if (message?.id?.startsWith('scc2-replay:')) continue;
      // A reply cannot precede this group's first real prompt. Do not carry old assistant text
      // collected before that prompt into it; it will be attached to the previous group when it closes.
      if (user && !current.hasUser) {
        if (turns.length) for (const before of current.messages) turns.at(-1).messages.push(before);
        current.messages = [];
        current.hasUser = true;
      }
      const content = Array.isArray(message?.content) ? message.content.filter(supported) : [];
      if (user || content.length) current.messages.push({ seq: event.seq, role: user ? 'user' : 'assistant', time: event.time, content });
    }
  }
  return { turns, open: current !== null, titleTime };
}

function summarize(messages, role, limit) {
  let text = '';
  for (const message of messages) {
    if (message.role !== role) continue;
    for (const block of message.content) {
      const value = block.type === 'text' ? block.text : block.attachment.name ?? '';
      // Bound the work here too, even if one source text is very large.
      const part = value.slice(0, limit * 2).replace(/\s+/gu, ' ').trim();
      if (!part) continue;
      text += (text ? ' · ' : '') + part;
      if (text.length >= limit) return text.slice(0, limit - 1) + '…';
    }
  }
  return text;
}

export function summarizeTurns(turns) {
  return turns.map((turn, i) => ({
    key: turn.key, number: turn.ordinal ?? i + 1, time: turn.time,
    prompt: summarize(turn.messages, 'user', 420),
    answer: summarize(turn.messages, 'assistant', 620),
    prompts: turn.messages.filter(item => item.role === 'user').length,
    attachments: turn.messages.reduce((total, message) => total + message.content.filter(block => block.type !== 'text').length, 0),
  }));
}
