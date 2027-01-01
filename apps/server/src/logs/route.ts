import type { LogRow } from '@labstead/protocol';
import type { Core, Who } from '../core.ts';
import { messageOf, Problem } from '../problem.ts';
import { type Level, levels } from './level.ts';
import { MOST_LINES, type Read } from './read.ts';

const PACE = 200;
const PER_MESSAGE = 1000;
const MOST_WAITING = 3000;
const BEAT = 20_000;
const EMPTY_AFTER = 2000;
const PER_ACCOUNT = 12;
const MOST_BACKLOG = -8;

const numberOf = (query: URLSearchParams, name: string) => {
  const text = query.get(name);
  const value = Number(text);
  return text && Number.isFinite(value) ? value : undefined;
};

export const addRoute = (core: Core, read: Read) => {
  const open = new Map<string, number>();

  const streamOf = (who: Who, query: URLSearchParams, left: AbortSignal) => {
    const kind = query.get('kind') ?? 'app';
    const id = query.get('id') ?? '';
    const item = core.items.one(kind, id);
    if (!item || !core.access.sees(who.me, item)) throw new Problem(404, 'missing', 'This item no longer exists');
    core.access.check(who.me, 'logs', kind === 'app' ? id : item.app);
    const count = open.get(who.me.id) ?? 0;
    if (count >= PER_ACCOUNT) throw new Problem(429, 'busy', 'Too many logs are open');
    const stop = new AbortController();
    const signal = AbortSignal.any([left, stop.signal]);
    const level = query.get('level') as Level;
    const rows = read(
      kind,
      id,
      {
        ...{
          since: numberOf(query, 'since'),
          until: numberOf(query, 'until'),
          search: query.get('search')?.slice(0, 200) || undefined,
        },
        ...{
          level: levels.includes(level) ? level : undefined,
          follow: query.get('follow') === '1' || query.get('follow') === 'true',
        },
        lines: Math.min(MOST_LINES, Math.max(1, Math.floor(numberOf(query, 'lines') ?? 500))),
      },
      { me: who.me, signal },
    );
    open.set(who.me.id, count + 1);

    const text = new TextEncoder();
    let waiting: LogRow[] = [];
    let skipped = 0;
    let timer: NodeJS.Timeout | undefined;
    let beat: NodeJS.Timeout | undefined;
    let empty: NodeJS.Timeout | undefined;
    let ended = false;
    const finish = () => {
      if (ended) return;
      ended = true;
      clearInterval(timer);
      clearInterval(beat);
      clearTimeout(empty);
      const now = (open.get(who.me.id) ?? 1) - 1;
      if (now > 0) open.set(who.me.id, now);
      else open.delete(who.me.id);
      stop.abort();
    };
    return new ReadableStream<Uint8Array>({
      start(controller) {
        const say = (event: string | null, data: unknown) => {
          if (!ended)
            controller.enqueue(text.encode(`${event ? `event: ${event}\n` : ''}data: ${JSON.stringify(data)}\n\n`));
        };
        const flush = () => {
          if (!waiting.length || (controller.desiredSize ?? 1) < MOST_BACKLOG) return;
          const rows = waiting.slice(0, PER_MESSAGE);
          waiting = waiting.slice(PER_MESSAGE);
          clearTimeout(empty);
          say(null, { rows, ...(skipped && { skipped }) });
          skipped = 0;
        };
        const close = () => {
          if (ended) return;
          finish();
          controller.close();
        };
        signal.addEventListener('abort', close);
        controller.enqueue(text.encode(': open\n\n'));
        timer = setInterval(flush, PACE);
        beat = setInterval(() => !ended && controller.enqueue(text.encode(': beat\n\n')), BEAT);
        empty = setTimeout(() => say(null, { rows: [] }), EMPTY_AFTER);
        void (async () => {
          try {
            for await (const { time, level: own, text: line, from } of rows) {
              waiting.push({ time, level: own, text: line, ...(from && { from }) });
              if (waiting.length > MOST_WAITING) {
                skipped += waiting.length - MOST_WAITING;
                waiting = waiting.slice(-MOST_WAITING);
              }
            }
            while (waiting.length && !ended) {
              flush();
              if (waiting.length) await new Promise((resolve) => setTimeout(resolve, 20));
            }
            say('end', {});
          } catch (error) {
            flush();
            if (!signal.aborted) say('trouble', { message: messageOf(error) });
          }
          close();
        })();
      },
      cancel: finish,
    });
  };

  core.api.routes.get('/api/logs', async (c) => {
    const who = await core.api.who(c.req.raw);
    if (!who) throw new Problem(401, 'login', 'Sign in first');
    const stream = streamOf(who, new URL(c.req.url).searchParams, c.req.raw.signal);
    return new Response(stream, {
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        'x-accel-buffering': 'no',
      },
    });
  });
};
