import type { Item } from '@labstead/sdk';
import { type Any, MINUTE } from '../../_media/api.ts';
import { itemsOf } from '../../_ups/items.ts';
import type { Outage, Reading } from '../../_ups/reading.ts';
import { lost, nameOf, readingOf } from '../../_ups/values.ts';
import { ask, askRange, type Labels, type Sample } from './api.ts';
import { keyOf } from './machines.ts';
import { onBattery, upsLabels, upsLive, upsMeasures, upsSeen } from './queries.ts';

const SEEN_AGE = 5 * MINUTE;
const DAY = 24 * 60 * MINUTE;
const LOOK_BACK = 30 * DAY;
const COARSE = 30 * MINUTE;
const FINE = MINUTE / 2;
const SAME_OUTAGE = 10 * MINUTE;
const MOST_OUTAGES = 20;
const MOST_STEPS = 1800;

const values: Record<string, [name: string, factor?: number]> = {
  nut_load: ['ups.load', 100],
  nut_battery_charge: ['battery.charge', 100],
  nut_battery_runtime_seconds: ['battery.runtime'],
  nut_input_voltage_volts: ['input.voltage'],
  nut_input_volts: ['input.voltage'],
  nut_real_power_watts: ['ups.realpower'],
  nut_real_power_nominal_watts: ['ups.realpower.nominal'],
  network_ups_tools_ups_load: ['ups.load'],
  network_ups_tools_battery_charge: ['battery.charge'],
  network_ups_tools_battery_runtime: ['battery.runtime'],
  network_ups_tools_input_voltage: ['input.voltage'],
  network_ups_tools_ups_realpower: ['ups.realpower'],
  network_ups_tools_ups_realpower_nominal: ['ups.realpower.nominal'],
  apcupsd_ups_load_percent: ['ups.load'],
  apcupsd_battery_charge_percent: ['battery.charge'],
  apcupsd_battery_time_left_seconds: ['battery.runtime'],
  apcupsd_line_volts: ['input.voltage'],
  apcupsd_nominal_power_watts: ['ups.realpower.nominal'],
};
const words: Record<string, string> = {
  ONLINE: 'OL',
  ONBATT: 'OB',
  LOWBATT: 'LB',
  REPLACEBATT: 'RB',
  OVERLOAD: 'OVER',
  COMMLOST: 'OFF',
};
const oldStates = ['', 'OL', 'OB', 'OB LB'];

interface Seen {
  at: number;
  upses: Map<string, Labels>;
  charges: Map<string, number>;
}
let seen: Seen | undefined;
let reading: Promise<Seen> | undefined;

const idOf = (labels: Labels) => `${keyOf(labels)}/${labels.ups ?? ''}`;

async function readSeen(lab: Any): Promise<Seen> {
  if (seen && Date.now() - seen.at < SEEN_AGE) return seen;
  reading ??= ask(lab, upsSeen)
    .then((samples) => {
      const upses = new Map<string, Labels>();
      const charges = new Map<string, number>();
      for (const { labels, value } of samples) {
        const id = idOf(labels);
        const [name, factor = 1] = values[labels.__name__ ?? ''] ?? [];
        if (name === 'battery.charge') charges.set(id, value * factor);
        upses.set(id, { ...labels, ...upses.get(id) });
      }
      seen = { at: Date.now(), upses, charges };
      return seen;
    })
    .finally(() => {
      reading = undefined;
    });
  return reading;
}
export const upsTargets = (lab: Any): Promise<Set<string>> =>
  readSeen(lab).then(
    ({ upses }) => new Set([...upses.values()].map(keyOf)),
    () => new Set(),
  );

const labelOf = (labels: Labels) => labels.ups || 'UPS';

function flagsOf(samples: Sample[]): string {
  const on = samples.filter(({ value }) => value > 0);
  const named = (name: string) => on.filter(({ labels }) => labels.__name__ === name).map(({ labels }) => labels);
  const flags = [
    ...named('nut_ups_status').map(({ status = '' }) => status),
    ...named('network_ups_tools_ups_status').map(({ flag = '' }) => flag),
    ...named('apcupsd_info').flatMap(({ status = '' }) => status.split(' ').flatMap((word) => words[word] ?? [])),
  ];
  const old = on.find(({ labels }) => labels.__name__ === 'nut_status');
  return flags.length || !old ? flags.join(' ') : (oldStates[old.value] ?? '');
}

export function readingFrom(id: string, labels: Labels, samples: Sample[]): Reading {
  const about: Record<string, string> = { 'ups.status': flagsOf(samples) };
  for (const { labels: own, value } of samples) {
    const [name, factor = 1] = values[own.__name__ ?? ''] ?? [];
    if (name) about[name] = String(value * factor);
  }
  const { description, manufacturer, mfr = manufacturer, model, serial, instance = '' } = labels;
  if (mfr) about['device.mfr'] = mfr;
  if (model) about['device.model'] = model;
  if (serial) about['device.serial'] = serial;
  return {
    ...readingOf(labelOf(labels), nameOf(description || undefined), about, []),
    id,
    place: `${instance}/${labels.ups ?? ''}`,
  };
}

function withNames(readings: Reading[], upses: Map<string, Labels>): Reading[] {
  const count = (name: string) => readings.filter((one) => one.name === name).length;
  return readings.map((one) => {
    const { ups, instance } = upses.get(one.id) ?? {};
    return count(one.name) > 1 ? { ...one, name: `${one.name} ${ups || instance}` } : one;
  });
}

export function windowsOf(points: [time: number, value: number][], gap: number): [from: number, to: number][] {
  const found: [number, number][] = [];
  for (const [time, value] of points) {
    const last = found.at(-1);
    if (value <= 0) continue;
    if (last && time - last[1] <= gap) last[1] = time;
    else found.push([time, time]);
  }
  return found;
}

async function pastOutages(lab: Any): Promise<Outage[]> {
  const now = Date.now();
  const lines = await askRange(lab, onBattery('', '30m'), { from: now - LOOK_BACK, to: now, step: COARSE });
  const rough = lines
    .flatMap(({ labels, points }) => windowsOf(points, COARSE).map(([from, to]) => ({ labels, from, to })))
    .sort((a, b) => a.from - b.from)
    .slice(-MOST_OUTAGES);
  const exact = await Promise.all(
    rough.map(async ({ labels, from, to }) => {
      const step = Math.max(FINE, Math.ceil((to - from + COARSE) / MOST_STEPS / 1000) * 1000);
      const query = onBattery(upsLabels(labels), `${step / 1000}s`);
      const fine = await askRange(lab, query, { from: from - COARSE, to, step });
      return fine.flatMap(({ points }) =>
        windowsOf(points, SAME_OUTAGE).map(
          ([start, end]): Outage => ({
            ups: idOf(labels),
            at: start - step,
            ...(now - end > 2 * MINUTE && { endedAt: end }),
          }),
        ),
      );
    }),
  );
  return exact.flat();
}

export async function collectUps(lab: Any) {
  const { upses, charges } = await readSeen(lab);
  if (upses.size === 0) return { ups: [], issue: [], event: [] };
  const live = Map.groupBy(await ask(lab, upsLive), ({ labels }) => idOf(labels));
  for (const [id, [first]] of live) if (!upses.has(id)) upses.set(id, first!.labels);
  const missing = [...upses.keys()].some((id) => !live.has(id));
  const targets = new Set(missing ? (await ask(lab, 'up')).map(({ labels }) => keyOf(labels)) : []);
  const readings = [...upses].flatMap(([id, labels]) => {
    const samples = live.get(id);
    const one = readingFrom(
      id,
      Object.assign({}, labels, ...(samples ?? []).map((sample) => sample.labels)),
      samples ?? [],
    );
    if (samples) return one;
    if (!targets.has(keyOf(labels))) return [];
    return { ...lost(id, one.name), model: one.model, place: one.place, charge: charges.get(id) };
  });
  return itemsOf(lab, withNames(readings, upses), { controls: false, past: () => pastOutages(lab) });
}

interface Asked {
  field: string;
  from: number;
  to: number;
  step: number;
}
export async function upsHistory(lab: Any, { id }: Item, { field, ...range }: Asked): Promise<[number, number][]> {
  const measure = upsMeasures[field];
  const labels = (await readSeen(lab)).upses.get(id);
  if (!measure || !labels) return [];
  const wide = `${Math.max(300, Math.ceil(range.step / 1000))}s`;
  const [line] = await askRange(lab, measure(upsLabels(labels), wide), range);
  return line?.points ?? [];
}
