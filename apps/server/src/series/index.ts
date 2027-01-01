import type { SeriesBucket as Bucket, Series } from '@labstead/protocol';
import type { Core, Module, SeriesId, SeriesStore, Who } from '../core.ts';
import { Problem } from '../problem.ts';
import { Chart } from './chart.ts';
import { DAY, fine, HOUR, LONGEST_KEEP, MINUTE } from './grid.ts';
import { createOlder, type Measured } from './older.ts';
import { spreadRises, spreadValues } from './past.ts';
import { HistoryStore, migrations } from './store.ts';
import { dayStarts } from './zone.ts';

const FLUSH_EVERY = 5 * MINUTE;
const WORK_TIME = 8;
const REST_TIME = 25;
const MOST_HOURS = 400 * 24;
const LONGEST_RANGE = 11 * 365 * DAY;

interface Past {
  end: number;
  points: Measured;
}
export interface SeriesPart extends SeriesStore {
  module: Module;
}

const checkRange = (from: number, to: number) => {
  if (!(from < to) || to - from > LONGEST_RANGE) throw new Problem(422, 'range', 'This period is not valid');
};

export const createSeries = (core: Core): SeriesPart => {
  core.db.migrate(migrations);
  const log = core.log('series');
  const older = createOlder(core);
  const isCounter = (kind: string, field: string) => Boolean(core.items.kind(kind)?.fields[field]?.counter);
  const store = new HistoryStore(core.db, {
    isCounter,
    keepOf(kind, id) {
      const days = (core.items.one(kind, id)?.from ?? []).map(
        ({ plugin }) => core.plugins.state(plugin)?.keep ?? LONGEST_KEEP,
      );
      return days.length ? Math.max(1, ...days) : LONGEST_KEEP;
    },
  });
  const stops: (() => void)[] = [];
  let working = false;

  const work = () => {
    if (working) return;
    working = true;
    const chores = store.chores(Date.now());
    const go = () => {
      const until = performance.now() + WORK_TIME;
      try {
        while (performance.now() < until)
          if (chores.next().done) {
            working = false;
            return;
          }
      } catch (error) {
        working = false;
        log.error('History could not be packed', { error });
        return;
      }
      setTimeout(go, REST_TIME).unref();
    };
    go();
  };

  const chartOf = async (of: SeriesId, from: number, to: number, points: number): Promise<Series> => {
    const chart = new Chart(from, to, points);
    store.scan(of, chart.start, to, chart.detail, chart.add);
    const first = chart.firstFilled ?? to;
    if (first - chart.start > chart.step * 2)
      for (const [time, value] of await older(of, chart.start, first, chart.step))
        if (time < first) chart.add(time, 1, value, value, value);
    return { kind: of.kind, id: of.id, field: of.field, step: chart.step, points: chart.points() };
  };

  const firstOwn = (of: SeriesId, from: number, to: number) => {
    let first = to;
    store.scan(of, from, to, 'coarse', (time) => {
      first = Math.min(first, time);
    });
    return first;
  };
  const pastOf = async (of: SeriesId, from: number, to: number): Promise<Past | undefined> => {
    if (!core.items.kind(of.kind)?.fields[of.field]?.history) return undefined;
    const end = firstOwn(of, from, to);
    if (end - from <= HOUR) return undefined;
    const step = end - from > MOST_HOURS * HOUR ? 3 * HOUR : HOUR;
    const points = await older(of, isCounter(of.kind, of.field) ? from - step : from, end, step);
    return { end, points: points.filter(([time]) => time <= end).sort(([a], [b]) => a - b) };
  };

  const startsOf = (from: number, to: number, by: 'hour' | 'day') => {
    checkRange(from, to);
    return by === 'day'
      ? dayStarts(from, to, core.settings.get().units.timeZone)
      : Array.from({ length: Math.ceil((to - from) / HOUR) }, (_, i) => Math.floor(from / HOUR + i) * HOUR);
  };

  const totals = (of: SeriesId, starts: number[], to: number, past?: Past): Bucket[] => {
    const counted = isCounter(of.kind, of.field);
    const list = starts.map((time): Bucket => ({ time, sum: null, mean: null, low: null, high: null }));
    const from = starts[0]!;
    const hours = new Float64Array(Math.ceil((to - from) / HOUR));
    const seen = new Float64Array(hours.length);
    let at = 0;
    const bucketAt = (time: number) => {
      if (time < starts[at]!) at = 0;
      while (at + 1 < starts.length && starts[at + 1]! <= time) at++;
      return list[at]!;
    };
    store.scan(of, from, to, 'coarse', (time, span, mean, low, high) => {
      const hour = Math.floor((time - from) / HOUR);
      if (hour < 0 || hour >= hours.length) return;
      hours[hour]! += mean * span;
      seen[hour]! += span;
      if (counted) return;
      const bucket = bucketAt(Math.max(time, from));
      bucket.low = Math.min(bucket.low ?? low, low);
      bucket.high = Math.max(bucket.high ?? high, high);
    });
    at = 0;
    const rises = new Float64Array(hours.length);
    if (past && counted)
      spreadRises(past.points, from, past.end, (hour, rise) => {
        if (hour >= hours.length) return;
        rises[hour]! += rise;
        seen[hour] ||= 1;
      });
    else if (past) {
      spreadValues(past.points, from, past.end, (hour, part, value) => {
        if (hour >= hours.length) return;
        hours[hour]! += value * part;
        seen[hour]! += part;
        const bucket = bucketAt(from + hour * HOUR);
        bucket.low = Math.min(bucket.low ?? value, value);
        bucket.high = Math.max(bucket.high ?? value, value);
      });
      at = 0;
    }
    const filled = new Map<Bucket, number>();
    hours.forEach((sum, hour) => {
      if (!seen[hour]) return;
      const bucket = bucketAt(from + hour * HOUR);
      bucket.sum = (bucket.sum ?? 0) + (counted ? rises[hour]! : sum / seen[hour]!);
      filled.set(bucket, (filled.get(bucket) ?? 0) + 1);
    });
    if (!counted) for (const [bucket, count] of filled) bucket.mean = bucket.sum! / count;
    const found = store.names.find(of);
    at = 0;
    if (found)
      store.tally.hours(found.series, from, to, (time, sum) => {
        const bucket = bucketAt(time);
        if (sum) bucket.sum = (bucket.sum ?? 0) + sum;
      });
    return list;
  };

  const part: SeriesPart = {
    add: (time, samples) => store.add(time, samples),
    read(of, from, to, points) {
      checkRange(from, to);
      return Promise.all(of.map((one) => chartOf(one, from, to, points)));
    },
    last(kind, id, field, from) {
      let min = Number.POSITIVE_INFINITY;
      let max = Number.NEGATIVE_INFINITY;
      let sum = 0;
      let count = 0;
      const now = Date.now() + fine.step;
      store.scan({ kind, id, field }, from, now, now - from > DAY ? 'middle' : 'fine', (_, span, mean, low, high) => {
        const slots = span / fine.step;
        min = Math.min(min, low);
        max = Math.max(max, high);
        sum += mean * slots;
        count += slots;
      });
      return count ? { min, max, mean: sum / count, count } : null;
    },
    peak(kind, id, field, days) {
      const now = Date.now() + fine.step;
      let peak: number | null = null;
      store.scan({ kind, id, field }, now - days * DAY, now, 'coarse', (_time, _span, _mean, _low, high) => {
        peak = Math.max(peak ?? high, high);
      });
      return peak;
    },
    async query(query, from, to, points) {
      checkRange(from, to);
      const [provider] = core.plugins.providers('metrics');
      if (!provider) throw new Problem(409, 'metrics', 'No metrics source is connected');
      const shape = new Chart(from, to, points);
      const found = await core.plugins.call<{ name: string; points: [number, number][] }[]>(
        provider.connection,
        ['metrics', 'query'],
        { query, from: shape.start, to, step: shape.step },
        { me: core.access.system('metrics') },
        { timeoutMs: 20_000 },
      );
      return found.map(({ name, points: measured }) => {
        const chart = new Chart(from, to, points);
        for (const [time, value] of measured) if (Number.isFinite(value)) chart.add(time, 1, value, value, value);
        return { name, points: chart.points() };
      });
    },
    count(of, add, time = Date.now()) {
      const { id } = store.names.make(of, Math.floor(Date.now() / DAY));
      store.tally.add(id, time, add);
    },
    sums(of, from, to, by) {
      const starts = startsOf(from, to, by);
      return of.map((one) => ({ kind: one.kind, id: one.id, field: one.field, list: totals(one, starts, to) }));
    },
    flush: () => store.flush(true),

    module: {
      name: 'series',
      start() {
        const mayRead = (who: Who, kind: string, id: string) => {
          const item = core.items.one(kind, id);
          return item !== undefined && core.access.sees(who.me, item);
        };
        const none = (of: SeriesId): Series => ({ ...of, step: fine.step, points: [] });
        core.api.handle({
          'series.read': async ({ of, from, to = Date.now(), points = 140 }, who) => {
            checkRange(from, to);
            return Promise.all(
              of.map((one) => (mayRead(who, one.kind, one.id) ? chartOf(one, from, to, points) : none(one))),
            );
          },
          'series.sums': async ({ of, from, to = Date.now(), by }, who) => {
            const starts = startsOf(from, to, by);
            return Promise.all(
              of.map(async (one) => {
                if (!mayRead(who, one.kind, one.id)) return { ...one, list: [] };
                return { ...one, list: totals(one, starts, to, await pastOf(one, starts[0]!, to)) };
              }),
            );
          },
          'metrics.query': ({ query, from, to = Date.now(), points = 140 }, { me }) => {
            if (me.apps) throw new Problem(403, 'blocked', `${me.name} is not allowed to read all metrics`);
            return part.query(query, from, to, points);
          },
        });
        stops.push(core.bus.on('samples', ({ time, list }) => store.add(time, list)));
        const timer = setInterval(() => {
          store.flush();
          work();
        }, FLUSH_EVERY).unref();
        stops.push(() => clearInterval(timer));
      },
      stop() {
        for (const stop of stops.splice(0)) stop();
        store.flush(true);
      },
    },
  };
  return part;
};
