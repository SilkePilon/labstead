import type { Core, SeriesId } from '../core.ts';
import { MINUTE } from './grid.ts';

const FRESH = 10 * MINUTE;
const FAILED = MINUTE;
const KEPT = 300;
const MOST_POINTS = 200_000;
const AT_ONCE = 6;
const LONGEST_WAIT = 10_000;

export type Measured = [time: number, value: number][];
interface Kept {
  until: number;
  size: number;
  answer: Promise<Measured>;
}

export const createOlder = (core: Core) => {
  const log = core.log('series');
  const kept = new Map<string, Kept>();
  const waiting: (() => void)[] = [];
  let busy = 0;

  const turn = async <T>(work: () => Promise<T>) => {
    if (busy >= AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve));
    else busy++;
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else busy--;
    }
  };

  const shrink = () => {
    const now = Date.now();
    let points = 0;
    for (const [key, { until, size }] of kept)
      if (until <= now) kept.delete(key);
      else points += size;
    for (const [key, { size }] of kept) {
      if (kept.size <= KEPT && points <= MOST_POINTS) return;
      kept.delete(key);
      points -= size;
    }
  };

  return ({ kind, id, field }: SeriesId, from: number, to: number, step: number): Promise<Measured> => {
    const source = core.plugins.able(kind, id, 'history');
    const item = source && core.items.one(kind, id);
    if (!source || !item) return Promise.resolve([]);
    const args = { item, field, from: Math.floor(from / step) * step, to: Math.ceil(to / step) * step, step };
    const key = [source.connection, kind, id, field, args.from, args.to, step].join('\n');
    const now = Date.now();
    const known = kept.get(key);
    if (known && known.until > now) return known.answer;
    const entry: Kept = { until: now + FRESH, size: 0, answer: Promise.resolve([]) };
    entry.answer = turn(() =>
      core.plugins.call<Measured>(
        source.connection,
        ['history', 'read'],
        args as never,
        { me: core.access.system('history') },
        { timeoutMs: LONGEST_WAIT },
      ),
    )
      .then((points) => {
        const clean = Array.isArray(points) ? points.filter(([, value]) => Number.isFinite(value)) : [];
        entry.size = clean.length;
        shrink();
        return clean;
      })
      .catch((error) => {
        entry.until = Date.now() + FAILED;
        log.debug('No older history', { connection: source.connection, kind, field, error });
        return [];
      });
    kept.delete(key);
    kept.set(key, entry);
    shrink();
    return entry.answer;
  };
};
