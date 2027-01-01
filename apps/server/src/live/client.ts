import type { Who } from '../core.ts';

export interface Packed {
  id: string;
  text: string | null;
}
interface Waiting {
  reset: boolean;
  entries: Map<string, string | null>;
  doc: string | null;
}
const PACE = 250;
const BUFFER = 64 * 1024;
const STUCK = 60_000;
const encoder = new TextEncoder();

export interface Client {
  id: string;
  who: Who;
  request: Request;
  topics: Map<string, Set<string>>;
  stream: ReadableStream<Uint8Array>;
  list(topic: string, entries: Packed[], reset: boolean): void;
  doc(topic: string, text: string): void;
  forget(topic: string): void;
  beat(): void;
  close(): void;
}

export const createClient = (id: string, build: string, who: Who, request: Request, gone: () => void): Client => {
  const waiting = new Map<string, Waiting>();
  let out: ReadableStreamDefaultController<Uint8Array> | null = null;
  let timer: NodeJS.Timeout | null = null;
  let sent = 0;
  let stuckSince = 0;

  const write = (text: string) => out?.enqueue(encoder.encode(text));
  const roomy = () => (out?.desiredSize ?? 0) > 0;
  const close = () => {
    if (!out) return;
    const last = out;
    out = null;
    if (timer) clearTimeout(timer);
    waiting.clear();
    try {
      last.close();
    } finally {
      gone();
    }
  };
  const flush = () => {
    timer = null;
    if (!out || !waiting.size) return;
    if (!roomy()) {
      stuckSince ||= Date.now();
      return;
    }
    stuckSince = 0;
    sent = Date.now();
    const parts: string[] = [];
    for (const [topic, { reset, entries, doc }] of waiting) {
      const name = JSON.stringify(topic);
      if (doc !== null) {
        parts.push(`data: {"topic":${name},"doc":${doc}}\n\n`);
        continue;
      }
      const set: string[] = [];
      const lost: string[] = [];
      for (const [entry, text] of entries) {
        if (text === null) lost.push(JSON.stringify(entry));
        else set.push(text);
      }
      const body = [
        `"topic":${name}`,
        ...(reset ? ['"reset":true'] : []),
        ...(set.length || reset ? [`"set":[${set.join(',')}]`] : []),
        ...(lost.length ? [`"gone":[${lost.join(',')}]`] : []),
      ];
      parts.push(`data: {${body.join(',')}}\n\n`);
    }
    waiting.clear();
    write(parts.join(''));
  };
  const plan = () => {
    if (out && !timer) timer = setTimeout(flush, Math.max(0, sent + PACE - Date.now()));
  };
  const stream = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        out = controller;
        write(
          `retry: 2000\n: ${' '.repeat(2048)}\n\ndata: ${JSON.stringify({ topic: 'hello', client: id, build })}\n\n`,
        );
      },
      pull() {
        if (waiting.size) plan();
      },
      cancel() {
        out = null;
        if (timer) clearTimeout(timer);
        waiting.clear();
        gone();
      },
    },
    { highWaterMark: BUFFER, size: (chunk) => chunk.byteLength },
  );

  return {
    id,
    who,
    request,
    topics: new Map(),
    stream,
    list(topic, entries, reset) {
      const now = reset ? undefined : waiting.get(topic);
      const next = now ?? { reset, entries: new Map<string, string | null>(), doc: null };
      for (const { id: entry, text } of entries) {
        if (next.reset && text === null) next.entries.delete(entry);
        else next.entries.set(entry, text);
      }
      if (!reset && !next.entries.size && !next.reset) return;
      waiting.set(topic, next);
      plan();
    },
    doc(topic, text) {
      waiting.set(topic, { reset: false, entries: new Map(), doc: text });
      plan();
    },
    forget(topic) {
      waiting.delete(topic);
    },
    beat() {
      if (!out) return;
      if (!roomy()) {
        stuckSince ||= Date.now();
        if (Date.now() - stuckSince > STUCK) close();
        return;
      }
      write(`data: {"topic":"pulse","time":${Date.now()}}\n\n`);
    },
    close,
  };
};
