import type { Draft, event, issue, Lab, ups } from '@labstead/sdk';
import type { Outage, Reading } from './reading.ts';

const MOST_OUTAGES = 20;

interface Memory {
  charges: Record<string, number>;
  outages: Outage[];
  problems: Record<string, number>;
}

const troubles: [id: string, has: (reading: Reading) => boolean, level: 'look' | 'bad', why: string][] = [
  ['worn', ({ worn }) => worn, 'look', 'The battery has to be replaced'],
  ['overloaded', ({ overloaded }) => overloaded, 'bad', 'More power is used than the UPS can give'],
  ['test', ({ testFailed }) => testFailed, 'look', 'The last battery test failed'],
  ['low', ({ low, onBattery }) => low && onBattery, 'bad', 'The battery is almost empty'],
];

export function follow(outages: Outage[], readings: Reading[], now: number): Outage[] {
  const next = outages.map((outage) => {
    const reading = readings.find(({ id }) => id === outage.ups);
    const over = outage.endedAt === undefined && reading?.online && !reading.onBattery;
    return over ? { ...outage, endedAt: now } : outage;
  });
  for (const { id, onBattery } of readings) {
    const open = next.some(({ ups, endedAt }) => ups === id && endedAt === undefined);
    if (onBattery && !open) next.push({ ups: id, at: now });
  }
  return next.slice(-MOST_OUTAGES);
}

const itemOf = (reading: Reading, charge: number, controls: boolean): Draft<typeof ups> => ({
  id: reading.id,
  name: reading.name,
  state: reading.online ? 'online' : 'offline',
  onBattery: reading.onBattery,
  charge,
  runtime: reading.runtime,
  load: reading.load,
  power: reading.power,
  input: reading.input,
  model: reading.model,
  serial: reading.serial,
  places: reading.place === undefined ? undefined : [reading.place],
  cannot: [...(controls && reading.testCommand ? [] : ['test']), ...(controls && reading.muteCommand ? [] : ['mute'])],
});

const eventOf = (outage: Outage, name: string): Draft<typeof event> => ({
  id: `${outage.ups}/${outage.at}`,
  name,
  at: outage.at,
  endedAt: outage.endedAt,
  type: 'outage',
  level: 'bad',
  reason: 'Power outage',
});

export async function itemsOf(
  lab: Pick<Lab, 'keep'>,
  readings: Reading[],
  { controls, known, past }: { controls: boolean; known?: Outage[]; past?: () => Promise<Outage[]> },
) {
  const before = (await lab.keep.get<Partial<Memory>>('memory')) ?? {};
  const now = Date.now();
  const earlier = before.outages ?? (await past?.().catch(() => [])) ?? [];
  const outages = known?.slice(-MOST_OUTAGES) ?? follow(earlier, readings, now);
  const charges = { ...before.charges };
  const problems: Record<string, number> = {};
  const issues: Draft<typeof issue>[] = [];
  for (const reading of readings) {
    if (reading.charge !== undefined) charges[reading.id] = reading.charge;
    for (const [name, has, level, why] of troubles) {
      if (!has(reading)) continue;
      const id = `${reading.id}/${name}`;
      const since = before.problems?.[id] ?? now;
      problems[id] = since;
      issues.push({ id, name: reading.name, level, why, since });
    }
  }
  const next: Memory = { charges, outages: known ? [] : outages, problems };
  if (JSON.stringify(next) !== JSON.stringify(before)) await lab.keep.set('memory', next);
  const names = new Map(readings.map(({ id, name }) => [id, name]));
  return {
    ups: readings.flatMap((reading) => {
      const charge = charges[reading.id];
      return charge === undefined ? [] : [itemOf(reading, charge, controls)];
    }),
    issue: issues,
    event: outages.filter(({ ups }) => names.has(ups)).map((outage) => eventOf(outage, names.get(outage.ups)!)),
  };
}
