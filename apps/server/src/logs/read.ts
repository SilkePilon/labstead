import type { Item, Json, LogLine, LogQuery } from '@labstead/sdk';
import type { Actor, Core } from '../core.ts';
import { Problem } from '../problem.ts';
import { type Level, levels } from './level.ts';
import { createReader, type Row, type Told } from './line.ts';

const USUAL_LINES = 500;
export const MOST_LINES = 5000;
const SEARCH_FACTOR = 10;
const FIRST_WAIT = 1500;
const QUIET_WAIT = 250;
const MOST_WAITING = 5000;
const MOST_SOURCES = 20;

export interface Search extends LogQuery {
  level?: Level;
}
interface Source {
  connection: string;
  item: Item;
  from?: string;
}

export const sourcesOf = (core: Core, kind: string, id: string): Source[] => {
  const item = core.items.one(kind, id);
  if (!item) return [];
  const own = core.plugins.able(kind, id, 'logs');
  if (own) return [{ connection: own.connection, item }];
  if (kind !== 'app') return item.app ? sourcesOf(core, 'app', item.app) : [];
  return core.items
    .all('part')
    .filter(({ app }) => app === id)
    .flatMap((part) => {
      const source = core.plugins.able('part', part.id, 'logs');
      return source ? [{ connection: source.connection, item: part, from: part.name }] : [];
    })
    .slice(0, MOST_SOURCES);
};

export const createRead = (core: Core) => {
  const fits = ({ search, level, since, until }: Search) => {
    const wanted = search?.toLowerCase();
    const least = level ? levels.indexOf(level) : 0;
    return ({ text, time, level: own }: Row) =>
      levels.indexOf(own) >= least &&
      (since === undefined || time >= since) &&
      (until === undefined || time <= until) &&
      (!wanted || text.toLowerCase().includes(wanted));
  };
  async function* linesOf({ connection, item, from }: Source, query: Search, actor: Actor): AsyncGenerator<Row & Told> {
    const { level: _, lines: limit = USUAL_LINES, ...rest } = query;
    const filtered = query.search || query.level;
    const lines = Math.min(MOST_LINES, filtered ? limit * SEARCH_FACTOR : limit);
    const read = createReader(core.settings.get().units.timeZone);
    const keep = fits(query);
    for await (const line of core.plugins.stream<LogLine>(
      connection,
      ['logs', 'read'],
      { item, query: { ...rest, lines } } as unknown as Json,
      actor,
    )) {
      const row = read(line);
      if (!row || !keep(row)) continue;
      row.from ??= from;
      yield row;
    }
  }

  async function* past(sources: Source[], query: Search, actor: Actor) {
    const limit = Math.min(MOST_LINES, query.lines ?? USUAL_LINES);
    const faults: unknown[] = [];
    const lists = await Promise.all(
      sources.map(async (source) => {
        const list: (Row & Told)[] = [];
        try {
          for await (const row of linesOf(source, query, actor)) {
            list.push(row);
            if (list.length >= limit * 2) list.splice(0, list.length - limit);
          }
        } catch (error) {
          faults.push(error);
        }
        return list;
      }),
    );
    if (faults.length === sources.length) throw faults[0];
    const all = lists.length === 1 ? lists[0]! : lists.flat().sort((a, b) => a.time - b.time);
    yield* all.slice(-limit);
  }

  async function* live(sources: Source[], query: Search, actor: Actor) {
    const limit = Math.min(MOST_LINES, query.lines ?? USUAL_LINES);
    const stop = new AbortController();
    const signal = actor.signal ? AbortSignal.any([actor.signal, stop.signal]) : stop.signal;
    let waiting: (Row & Told)[] = [];
    let wake = () => {};
    let active = sources.length;
    let last = Date.now();
    const faults: unknown[] = [];
    const ring = () => wake();
    signal.addEventListener('abort', ring);
    const pump = async (source: Source) => {
      try {
        for await (const row of linesOf(source, query, { ...actor, signal })) {
          if (signal.aborted) return;
          waiting.push(row);
          if (waiting.length > MOST_WAITING) waiting.splice(0, waiting.length - MOST_WAITING);
          last = Date.now();
          wake();
        }
      } catch (error) {
        if (!signal.aborted) faults.push(error);
      } finally {
        active--;
        wake();
      }
    };
    for (const source of sources) void pump(source);
    const next = (longest: number) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, longest);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    try {
      const begun = Date.now();
      while (
        active &&
        !signal.aborted &&
        Date.now() - begun < FIRST_WAIT &&
        (!waiting.length || Date.now() - last < QUIET_WAIT)
      )
        await next(QUIET_WAIT);
      const first = waiting.sort((a, b) => a.time - b.time).slice(-limit);
      waiting = [];
      yield* first;
      while (!signal.aborted && (active || waiting.length)) {
        if (!waiting.length) await next(60_000);
        const rows = waiting;
        waiting = [];
        yield* rows;
      }
      if (faults.length === sources.length && !signal.aborted) throw faults[0];
    } finally {
      stop.abort();
      signal.removeEventListener('abort', ring);
    }
  }

  return (kind: string, id: string, query: Search, actor: Actor): AsyncGenerator<Row & Told> => {
    const sources = sourcesOf(core, kind, id);
    if (!sources.length) throw new Problem(404, 'logs', 'No logs are available');
    return query.follow ? live(sources, query, actor) : past(sources, query, actor);
  };
};
export type Read = ReturnType<typeof createRead>;
