import type { Draft, powerMeter } from '@labstead/sdk';
import type { House, Thing } from './house.ts';
import type { EnergySource } from './shapes.ts';
import { amountOf } from './states.ts';

type Meter = Draft<typeof powerMeter>;
interface Flow {
  in?: Thing;
  out?: Thing;
}
interface Used {
  id: string;
  name: string;
  power: Thing;
  energy?: Thing;
  within?: string;
}
export interface EnergyPlan {
  flows: Flow[];
  counters: Thing[];
  devices: Used[];
}

const HOME = 'home';
const watts: Record<string, number> = { mW: 0.001, W: 1, kW: 1000, MW: 1e6 };
const kilowattHours: Record<string, number> = { Wh: 0.001, kWh: 1, MWh: 1000, GWh: 1e6, MJ: 1 / 3.6, GJ: 1000 / 3.6 };
const phase = /(^|[\s_])(l|phase[\s_]?)[123abc]([\s_]|$)/i;
const giving = /produc|return|export|inject|feed|deliver|solar/i;

const inUnit = (thing: Thing | undefined, units: Record<string, number>) => {
  const factor = units[thing?.state.a.unit_of_measurement ?? ''];
  const value = thing && amountOf(thing.state);
  return factor === undefined || value === undefined ? undefined : value * factor;
};
const wattsOf = (thing: Thing | undefined) => inUnit(thing, watts);
const isPower = ({ domain, state: { a } }: Thing) => domain === 'sensor' && a.device_class === 'power';

const besides = (house: House, energy: string | null | undefined) => {
  const device = house.things.get(energy ?? '')?.device;
  return (house.byDevice.get(device?.id ?? '') ?? []).filter(
    (thing) => isPower(thing) && !thing.quiet && !phase.test(`${thing.own ?? ''} ${thing.id.replaceAll('_', ' ')}`),
  );
};

function flowOf(house: House, source: EnergySource): Flow | undefined {
  const rate = source.stat_rate ?? source.power?.[0]?.stat_rate;
  const given = house.things.get(rate ?? '');
  if (given) return { in: given };
  const energy = source.stat_energy_from ?? source.flow_from?.[0]?.stat_energy_from;
  const found = besides(house, energy);
  if (source.type !== 'grid') return found.length === 1 ? { in: found[0] } : undefined;
  const flow = {
    in: found.find(({ id, own }) => !giving.test(own ?? id)),
    out: found.find(({ id, own }) => giving.test(own ?? id)),
  };
  return flow.in && flow;
}

const sources = new Set(['grid', 'solar', 'battery']);
export function planEnergy(house: House): EnergyPlan {
  const { prefs, things } = house;
  const used = (prefs?.energy_sources ?? []).filter(({ type }) => sources.has(type));
  const flows = used.map((source) => flowOf(house, source));
  const isComplete = used.some(({ type }) => type === 'grid') && flows.every((flow) => flow !== undefined);
  const gridOnly = used.every(({ type }) => type === 'grid');
  const gridIds = gridOnly
    ? used.flatMap(({ stat_energy_from, flow_from = [] }) => [
        ...(stat_energy_from ? [stat_energy_from] : []),
        ...flow_from.map(({ stat_energy_from: id }) => id),
      ])
    : [];
  const counters = gridIds.flatMap((id) => things.get(id) ?? []);

  const devices = (prefs?.device_consumption ?? []).flatMap((entry): Used[] => {
    const energy = things.get(entry.stat_consumption);
    const beside = besides(house, entry.stat_consumption);
    const power = things.get(entry.stat_rate ?? '') ?? (beside.length === 1 ? beside[0] : undefined);
    if (!power) return [];
    const owner = energy?.device ?? power.device;
    return [
      {
        id: entry.stat_consumption,
        name: entry.name || owner?.name_by_user || owner?.name || (energy ?? power).name,
        power,
        energy,
        within: entry.included_in_stat,
      },
    ];
  });
  return {
    flows: isComplete ? flows.filter((flow) => flow !== undefined) : [],
    counters: counters.length === gridIds.length ? counters : [],
    devices,
  };
}

const sum = (values: (number | undefined)[]) =>
  values.length === 0 || values.includes(undefined)
    ? undefined
    : values.reduce<number>((total, value) => total + value!, 0);

export function meterItems({ flows, counters, devices }: EnergyPlan, link: string): Meter[] {
  const total = sum(flows.flatMap((flow) => [wattsOf(flow.in), ...(flow.out ? [-(wattsOf(flow.out) ?? 0)] : [])]));
  const readable = devices.filter(({ power }) => wattsOf(power) !== undefined);
  const ids = new Set(readable.map(({ id }) => id));
  const home: Meter[] =
    total === undefined
      ? []
      : [
          {
            id: HOME,
            name: 'Home',
            link,
            measures: 'total',
            power: Math.max(0, total),
            energy: sum(counters.map((counter) => inUnit(counter, kilowattHours))),
          },
        ];
  return [
    ...home,
    ...readable.map(
      ({ id, name, power, energy, within }): Meter => ({
        id,
        name,
        link,
        measures: 'other',
        power: Math.max(0, wattsOf(power)!),
        energy: inUnit(energy, kilowattHours),
        within: within && ids.has(within) ? within : home.length > 0 ? HOME : undefined,
      }),
    ),
  ];
}
export const meterThings = ({ flows, counters, devices }: EnergyPlan) => [
  ...flows.flatMap((flow) => [flow.in, flow.out]),
  ...counters,
  ...devices.flatMap(({ power, energy }) => [power, energy]),
];
