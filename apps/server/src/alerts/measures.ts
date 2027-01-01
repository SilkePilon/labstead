import type { Series } from '@labstead/protocol';
import { growth, type Point } from '@labstead/sdk';
import type { Core } from '../core.ts';
import { DAY, HOUR, MINUTE } from './time.ts';

const PER_READ = 60;
const LEAST_GROWTH = 3 * DAY;

interface Want {
  kind: string;
  id: string;
  field: string;
  size?: number;
}
interface Known {
  value: number | undefined;
  raw: number;
  at: number;
}

export const createMeasures = (core: Core, ready: (kind: string, id: string) => void) => {
  const log = core.log('alerts');
  const known = new Map<string, Known>();
  const wanted = new Map<string, Want>();
  let busy = false;
  const keyOf = ({ kind, id, field }: Want) => `${kind}\n${id}\n${field}`;

  const pointsOf = ({ points }: Series): Point[] =>
    points.flatMap(([time, value]) => (value === null ? [] : [[time, value] as const]));
  const keep = (want: Want, value: number | undefined) => {
    const entry = known.get(keyOf(want));
    if (!entry) return;
    entry.value = value;
    entry.at = Date.now();
    ready(want.kind, want.id);
  };
  const countAll = (list: Want[]) => {
    if (!list.length) return;
    const now = Date.now();
    const found = core.series.sums(list, now - DAY, now, 'hour');
    for (const [at, want] of list.entries())
      keep(
        want,
        found[at]!.list.reduce((total, { sum }) => total + (sum ?? 0), 0),
      );
  };
  const readAll = async (list: Want[], period: number, take: (want: Want, series: Series) => number | undefined) => {
    const now = Date.now();
    for (let i = 0; i < list.length; i += PER_READ) {
      const piece = list.slice(i, i + PER_READ);
      const found = await core.series.read(piece, now - period, now, 120);
      for (const [at, want] of piece.entries()) keep(want, take(want, found[at]!));
    }
  };
  const ask = (want: Want, raw: number, oldest: (known: Known) => number) => {
    const key = keyOf(want);
    let entry = known.get(key);
    if (!entry) known.set(key, (entry = { value: undefined, raw, at: 0 }));
    if (Date.now() - entry.at > oldest(entry) || (entry.raw !== raw && want.size === undefined)) wanted.set(key, want);
    entry.raw = raw;
    return entry.value;
  };
  return {
    increase: (kind: string, id: string, field: string, raw: number) =>
      ask({ kind, id, field }, raw, ({ value }) => (value ? 5 * MINUTE : 6 * HOUR)),
    fullIn: (kind: string, id: string, field: string, size: number) =>
      ask({ kind, id, field, size }, size, () => 2 * HOUR),
    forget(kind: string, id: string) {
      for (const key of known.keys()) if (key.startsWith(`${kind}\n${id}\n`)) known.delete(key);
    },
    async work() {
      if (busy || !wanted.size) return;
      busy = true;
      const list = [...wanted.values()];
      wanted.clear();
      try {
        countAll(list.filter(({ size }) => size === undefined));
        await readAll(
          list.filter(({ size }) => size !== undefined),
          30 * DAY,
          ({ size }, series) => {
            const found = growth(pointsOf(series), size, { least: LEAST_GROWTH });
            return found && (found.fullIn ?? Number.POSITIVE_INFINITY);
          },
        );
      } catch (error) {
        log.warn('Limits could not be compared with the history', { error });
      } finally {
        busy = false;
      }
    },
  };
};
export type Measures = ReturnType<typeof createMeasures>;
