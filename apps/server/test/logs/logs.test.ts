import type { LogRow } from '@labstead/protocol';
import type { Item, LogLine } from '@labstead/sdk';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor } from '../../src/core.ts';
import { createLogs } from '../../src/logs/index.ts';
import { Problem } from '../../src/problem.ts';
import { fakeCore } from '../fake-core.ts';

const MINUTE = 60_000;
const START = Date.UTC(2026, 11, 31, 12);
const actor = { me: { id: 'alex' } } as Actor;

const setup = (kinds: string[] = ['app']) => {
  const core = fakeCore();
  core.plugins.able = (kind, id, ability) =>
    ability === 'logs' && kinds.includes(String(kind)) && core.items.one(kind, id)
      ? { plugin: 'docker', connection: `docker-${id}`, id }
      : undefined;
  core.api.routes = new Hono();
  core.api.routes.onError((error, c) => c.text(error.message, error instanceof Problem ? error.status : 500));
  core.api.who = async () => ({ me: { id: 'alex', name: 'Alex', apps: null } }) as never;
  const logs = createLogs(core);
  logs.module.start!(core);
  return { core, logs };
};
const all = async <T>(list: AsyncIterable<T>) => {
  const found: T[] = [];
  for await (const one of list) found.push(one);
  return found;
};
const messages = async (response: Response, until: (text: string) => boolean = () => false) => {
  let text = '';
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    text += part.value;
    if (until(text)) break;
  }
  await reader.cancel();
  const rows = [...text.matchAll(/^data: (\{"rows".*)$/gm)].flatMap(
    ([, data]) => (JSON.parse(data!) as { rows: LogRow[] }).rows,
  );
  return { text, rows };
};

describe('reading logs', () => {
  it('joins the containers of an app in order of time', async () => {
    const { core, logs } = setup(['part']);
    core.put('app', [{ id: 'immich', state: 'running' }]);
    core.put('part', [
      { id: 'server', app: 'immich' },
      { id: 'learning', app: 'immich' },
      { id: 'other', app: 'x' },
    ]);
    core.answer('logs.read', ((_: never, connection: string) =>
      connection === 'docker-server'
        ? [
            { time: 1, text: 'a' },
            { time: 3, text: 'c' },
          ]
        : [{ time: 2, text: 'ERROR b' }]) as never);
    expect(await all(logs.read('app', 'immich', {}, actor))).toEqual([
      { time: 1, text: 'a', level: 'info', from: 'server' },
      { time: 2, text: 'ERROR b', level: 'error', from: 'learning' },
      { time: 3, text: 'c', level: 'info', from: 'server' },
    ]);
  });

  it('searches, limits and says when there are no logs', async () => {
    const { core, logs } = setup();
    core.put('app', [{ id: 'web', state: 'running' }]);
    core.answer('logs.read', () =>
      Array.from({ length: 100 }, (_, i) => ({ time: i, text: i % 2 ? `Hit ${i}` : 'miss' })),
    );
    const found = await all(logs.read('app', 'web', { search: 'hit', lines: 3 }, actor));
    expect(found.map(({ text }) => text)).toEqual(['Hit 95', 'Hit 97', 'Hit 99']);
    await expect(all(logs.read('app', 'gone', {}, actor))).rejects.toThrow('No logs are available');
  });

  it('sends rows to the browser with a level and ends', async () => {
    const { core } = setup();
    core.put('app', [{ id: 'web', state: 'running' }]);
    core.answer('logs.read', () => [
      { time: 1, text: 'ok' },
      { time: 2, text: 'ERROR x' },
    ]);
    const response = await core.api.routes.request('/api/logs?kind=app&id=web&level=error');
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const { text, rows } = await messages(response);
    expect(rows).toEqual([{ time: 2, level: 'error', text: 'ERROR x' }]);
    expect(text).toContain('event: end');
    expect((await core.api.routes.request('/api/logs?kind=app&id=none')).status).toBe(404);
  });

  it('follows new lines, and stops the source when the browser leaves', async () => {
    const { core } = setup();
    core.put('app', [{ id: 'web', state: 'running' }]);
    let stopped = false;
    core.plugins.stream = async function* (_connection: string, _path: string[], _args: unknown, { signal }: Actor) {
      yield { time: 2, text: 'second' };
      yield { time: 1, text: 'first' };
      await new Promise((resolve) => setTimeout(resolve, 400));
      yield { time: 3, text: 'new' };
      await new Promise((resolve) => signal!.addEventListener('abort', resolve));
      stopped = true;
    } as never;
    const response = await core.api.routes.request('/api/logs?id=web&follow=1');
    const { rows } = await messages(response, (text) => text.includes('new'));
    expect(rows.map(({ text }) => text)).toEqual(['first', 'second', 'new']);
    await vi.waitFor(() => expect(stopped).toBe(true));
  });

  it('drops lines instead of filling memory when an app is too fast', async () => {
    const { core } = setup();
    core.put('app', [{ id: 'loud', state: 'running' }]);
    core.plugins.stream = async function* (_connection: string, _path: string[], _args: unknown, { signal }: Actor) {
      for (let i = 0; !signal!.aborted; i++) {
        yield { time: i, text: `line ${i}` };
        if (i % 500 === 0) await new Promise((resolve) => setTimeout(resolve, 1));
      }
    } as never;
    const response = await core.api.routes.request('/api/logs?id=loud&follow=1');
    const { text, rows } = await messages(response, (now) => now.includes('"skipped"'));
    expect(text).toContain('"skipped"');
    expect(rows.length).toBeLessThan(20_000);
  });
});

describe('scanning logs', () => {
  beforeEach(() =>
    vi.useFakeTimers({ now: START, toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'Date'] }),
  );
  afterEach(() => vi.useRealTimers());

  it('counts equal errors once, over several rounds, and can ignore one', async () => {
    const { core, logs } = setup();
    core.put('app', [
      { id: 'nextcloud', state: 'running' },
      { id: 'off', state: 'stopped' },
    ]);
    const lines: LogLine[] = [];
    core.answer('logs.read', ({ query }: { query: { since: number } }) =>
      lines.filter(({ time }) => time! >= query.since),
    );
    const errors = () =>
      core.items.all('logError') as unknown as (Item & { count: number; firstAt: number; lastAt: number })[];
    lines.push(
      { time: START, text: 'ERROR user 5 locked' },
      { time: START + 1, text: 'ERROR user 6 locked' },
      { time: START + 2, text: 'fine' },
    );
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(errors()).toMatchObject([
      { name: 'user 5 locked', app: 'nextcloud', count: 2, firstAt: START, lastAt: START + 1, level: 'error' },
    ]);
    lines.push(
      { time: START + MINUTE, text: 'ERROR user 7 locked' },
      { time: START + MINUTE, text: 'panic: disk full' },
    );
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(
      errors()
        .map(({ count }) => count)
        .sort(),
    ).toEqual([1, 3]);
    logs.ignore(errors()[0]!.id, true);
    expect(core.applied.at(-1)!.items.logError).toHaveLength(1);
    expect(logs.ignored()).toMatchObject([{ app: 'nextcloud', name: 'user 5 locked' }]);
    lines.push({ time: START + 3 * MINUTE, text: 'ERROR user 8 locked' });
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(core.applied.at(-1)!.items.logError).toHaveLength(1);
  });

  it('keeps at most 50 errors per app and nothing of the other lines', async () => {
    const { core, logs } = setup();
    core.put('app', [{ id: 'loud', state: 'running' }]);
    const words = (i: number) => String(i).replace(/\d/g, (digit) => 'abcdefghij'[Number(digit)]!);
    core.answer('logs.read', () =>
      Array.from({ length: 5000 }, (_, i) => ({ time: START + i, text: `ERROR ${words(i)} failed` })),
    );
    await vi.advanceTimersByTimeAsync(MINUTE);
    for (let i = 0; i < 100; i++) await new Promise((resolve) => setImmediate(resolve));
    logs.module.stop!(core);
    expect(core.applied.at(-1)!.items.logError).toHaveLength(50);
    expect(core.db.get<{ n: number }>('SELECT count(*) AS n FROM logs_errors')!.n).toBe(50);
  });
});
