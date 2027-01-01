import type { Item } from '@labstead/sdk';
import type { NasLab } from './options.ts';
import { use } from './session.ts';
import type { Interface, SystemInfo } from './shapes.ts';

type Points = [time: number, value: number][];
interface Graph {
  name: string;
  legend: string[];
  data: (number | null)[][];
}

type Row = Map<string, number>;
interface Source {
  name: string;
  pick(row: Row): number | undefined;
}

const KILOBIT = 125;
const times = (value: number | undefined, factor: number) => (value === undefined ? undefined : value * factor);
const hottest = (row: Row) => {
  const top = Math.max(0, ...row.values());
  return top > 0 ? top : undefined;
};
const sources: Record<string, Source[]> = {
  cpu: [{ name: 'cpu', pick: (row) => row.get('cpu') }],
  load: [{ name: 'load', pick: (row) => row.get('shortterm') }],
  temperature: [{ name: 'cputemp', pick: hottest }],
  memoryUsed: [
    { name: 'memory', pick: (row) => times(row.get('available'), -1) },
    { name: 'arcsize', pick: (row) => times(row.get('size') ?? row.get('arcsize'), -1) },
  ],
  download: [{ name: 'interface', pick: (row) => times(row.get('received'), KILOBIT) }],
  upload: [{ name: 'interface', pick: (row) => times(row.get('sent'), KILOBIT) }],
};

export function thin(points: Points, from: number, step: number): Points {
  const groups = new Map<number, { sum: number; count: number }>();
  for (const [time, value] of points) {
    const at = Math.floor((time - from) / step);
    const group = groups.get(at) ?? { sum: 0, count: 0 };
    groups.set(at, { sum: group.sum + value, count: group.count + 1 });
  }
  return [...groups].map(([at, { sum, count }]) => [from + at * step, sum / count]);
}

const rowOf = (legend: string[], values: (number | null)[]): Row =>
  new Map(
    legend.slice(1).flatMap((name, index) => {
      const value = values[index];
      return typeof value === 'number' ? [[name, value] as const] : [];
    }),
  );

export const readHistory = (
  lab: NasLab,
  { item, field, from, to, step }: { item: Item; field: string; from: number; to: number; step: number },
): Promise<Points> =>
  use(lab, async (session) => {
    const wanted = sources[field];
    if (item.id !== 'system' || !wanted) return [];
    const cards = (await session.call<Interface[]>('interface.query')).filter(({ type }) => type === 'PHYSICAL');
    const graphs = wanted.flatMap(({ name }) =>
      name === 'interface' ? cards.map((card) => ({ name, identifier: card.name })) : [{ name }],
    );
    if (graphs.length === 0) return [];
    const found = await session.call<Graph[]>('reporting.netdata_get_data', graphs, {
      start: Math.floor(from / 1000),
      end: Math.floor(to / 1000),
      aggregate: false,
    });
    const base = field === 'memoryUsed' ? (await session.call<SystemInfo>('system.info')).physmem : 0;
    const sums = new Map<number, { sum: number; parts: number }>();
    for (const { name, legend, data } of found) {
      const source = wanted.find((one) => one.name === name);
      for (const [time, ...values] of data) {
        const value = source?.pick(rowOf(legend, values));
        if (!time || value === undefined) continue;
        const { sum, parts } = sums.get(time) ?? { sum: base, parts: 0 };
        sums.set(time, { sum: sum + value, parts: parts + 1 });
      }
    }
    const whole = [...sums].filter(([, { parts }]) => parts === found.length);
    return thin(
      whole.map(([time, { sum }]) => [time * 1000, sum]),
      from,
      step,
    ).filter(([time]) => time >= from && time <= to);
  });
