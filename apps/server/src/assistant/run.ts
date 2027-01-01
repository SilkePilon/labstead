import type { ChatChunk, ChatMark, TalkPart, TalkTurn } from '@labstead/protocol';
import type { Sink } from './loop.ts';
import type { Shown } from './tools/types.ts';

type Listener = (chunk: ChatChunk) => void;

export class Run implements Sink {
  readonly stop = new AbortController();
  readonly turn: string;
  readonly mark: ChatMark;
  #parts: { id: string; part: TalkPart; open?: boolean }[];
  #listeners = new Set<Listener>();
  #count = 0;
  #over = false;

  constructor(turn: string, mark: ChatMark, parts: TalkPart[] = []) {
    this.turn = turn;
    this.mark = mark;
    this.#parts = parts.map((part, i) => ({ id: `old-${i}`, part }));
  }
  get parts(): TalkPart[] {
    return this.#parts.map(({ part }) => part);
  }
  get over() {
    return this.#over;
  }
  #tell(chunk: ChatChunk) {
    for (const listen of [...this.#listeners]) listen(chunk);
  }
  #put(id: string, part: Exclude<TalkPart, { type: 'text' }>) {
    const known = this.#parts.find((one) => one.id === id);
    if (known) known.part = part;
    else this.#parts.push({ id, part });
    this.#tell({ type: 'data-part', id, data: part });
  }
  text(id: string, delta: string) {
    const known = this.#parts.find((one) => one.id === id);
    if (known?.part.type === 'text') known.part = { type: 'text', text: known.part.text + delta };
    else {
      this.#parts.push({ id, part: { type: 'text', text: delta }, open: true });
      this.#tell({ type: 'text-start', id });
    }
    this.#tell({ type: 'text-delta', id, delta });
  }
  drop(id: string) {
    this.#parts = this.#parts.filter((one) => one.id !== id);
    this.#tell({ type: 'data-drop', id, data: {} });
  }
  step(id: string, step: { icon: string; text: string; state: 'busy' | 'done' | 'failed' }) {
    this.#put(`step-${id}`, { type: 'step', ...step });
  }
  show(part: Shown) {
    this.#put(`part-${++this.#count}`, part);
  }
  follow(listen: Listener): () => void {
    listen({ type: 'start', messageId: this.turn, messageMetadata: this.mark });
    for (const { id, part } of this.#parts) {
      if (part.type === 'text') {
        listen({ type: 'text-start', id });
        listen({ type: 'text-delta', id, delta: part.text });
      } else listen({ type: 'data-part', id, data: part });
    }
    this.#listeners.add(listen);
    return () => this.#listeners.delete(listen);
  }
  settle() {
    for (const one of this.#parts) {
      if (one.part.type === 'step' && one.part.state === 'busy') one.part = { ...one.part, state: 'failed' };
    }
  }
  end(state: TalkTurn['state'], fault?: string) {
    this.#over = true;
    for (const one of this.#parts) if (one.open) this.#tell({ type: 'text-end', id: one.id });
    if (fault) this.#tell({ type: 'error', errorText: fault });
    this.#tell({ type: 'finish', messageMetadata: { state } });
    this.#listeners.clear();
  }
}

const BEAT = 15_000;
export function streamOf(run: Run): Response {
  const encoder = new TextEncoder();
  let leave = () => {};
  let beat: NodeJS.Timeout;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (text: string) => controller.enqueue(encoder.encode(text));
      const close = () => {
        clearInterval(beat);
        send('data: [DONE]\n\n');
        controller.close();
      };
      beat = setInterval(() => send(': wait\n\n'), BEAT);
      leave = run.follow((chunk) => {
        send(`data: ${JSON.stringify(chunk)}\n\n`);
        if (chunk.type === 'finish') close();
      });
    },
    cancel() {
      clearInterval(beat);
      leave();
    },
  });
  return new Response(body, {
    headers: {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
      'x-vercel-ai-ui-message-stream': 'v1',
    },
  });
}
