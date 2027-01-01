import type { Draft, issue, sensor } from '@labstead/sdk';
import type { House, Thing } from './house.ts';
import { amountOf, changedAt, isGone, isKnown, numberOf } from './states.ts';

type SensorItem = Draft<typeof sensor>;
type SensorType = SensorItem['type'];
export interface Measure {
  thing: Thing;
  type: SensorType;
  battery?: Thing;
  inMachine?: boolean;
  short?: boolean;
  order?: number;
}
export interface SensorPlan {
  measures: Measure[];
  flatBatteries: Thing[];
}

const numbers: Record<string, SensorType> = {
  temperature: 'temperature',
  humidity: 'humidity',
  carbon_dioxide: 'air',
  pm25: 'air',
  aqi: 'air',
  volatile_organic_compounds: 'air',
  volatile_organic_compounds_parts: 'air',
  carbon_monoxide: 'air',
  pm10: 'air',
  radon: 'air',
};
const airOrder = Object.keys(numbers);
const MOST_AIR = 2;
const ROOM = 10;
const signals: Record<string, SensorType> = {
  motion: 'motion',
  occupancy: 'motion',
  presence: 'motion',
  door: 'door',
  window: 'door',
  garage_door: 'door',
  opening: 'door',
  moisture: 'water',
  smoke: 'smoke',
  gas: 'smoke',
  carbon_monoxide: 'smoke',
};
const covers = new Set(['door', 'garage', 'gate', 'window']);
const lockOpen = new Set(['unlocked', 'unlocking', 'open', 'opening', 'jammed']);
const watching = /^(armed|arming|pending|triggered)/;

const computers = new Set([
  'systemmonitor',
  'glances',
  'synology_dsm',
  'qnap',
  'proxmoxve',
  'unifi',
  'fritz',
  'nut',
  'apcupsd',
  'hassio',
  'opnsense',
  'mikrotik',
  'kitchen_appliance',
]);
const charging = new Set(['vacuum', 'lawn_mower', 'media_player', 'device_tracker']);
const printing = new Set(['ipp', 'octoprint', 'prusalink', 'bambu_lab', 'brother', 'moonraker']);
const wearables = new Set(['mobile_app', 'icloud', 'fitbit', 'withings', 'garmin_connect']);

const classOf = ({ state }: Thing) => state.a.device_class ?? '';
const isForeign = ({ platform = '', device }: Thing) =>
  computers.has(platform) || printing.has(platform) || device?.entry_type === 'service';

export function typeOf(thing: Thing): SensorType | undefined {
  const { domain, state } = thing;
  if (domain === 'lock') return 'lock';
  if (domain === 'alarm_control_panel') return 'alarm';
  if (domain === 'binary_sensor') return signals[classOf(thing)];
  if (domain === 'cover') return covers.has(classOf(thing)) ? 'door' : undefined;
  if (domain === 'climate') return numberOf(state.a.current_temperature) === undefined ? undefined : 'temperature';
  return domain === 'sensor' && !isForeign(thing) ? numbers[classOf(thing)] : undefined;
}

const isRechargeable = (things: Thing[]) =>
  things.some(
    (thing) =>
      charging.has(thing.domain) || wearables.has(thing.platform ?? '') || classOf(thing) === 'battery_charging',
  );
const isOwnBattery = (thing: Thing, soc: Set<string>) =>
  classOf(thing) === 'battery' && !isForeign(thing) && !wearables.has(thing.platform ?? '') && !soc.has(thing.id);

const typeOrder: SensorType[] = ['lock', 'door', 'smoke', 'water', 'motion', 'temperature', 'humidity', 'air'];
const airRank = (thing: Thing) => airOrder.indexOf(classOf(thing));
function thin(measures: Measure[]): Measure[] {
  const of = (type: SensorType) => measures.filter((measure) => measure.type === type);
  const air = of('air')
    .sort((a, b) => airRank(a.thing) - airRank(b.thing))
    .slice(0, MOST_AIR);
  const motion = of('motion').slice(0, 1);
  const warm = of('temperature');
  const measured = warm.filter(({ thing }) => thing.domain !== 'climate');
  const spare = measured.length > 0 ? new Set(warm.filter((one) => !measured.includes(one))) : new Set();
  return measures.filter(
    (one) =>
      !spare.has(one) && (one.type !== 'air' || air.includes(one)) && (one.type !== 'motion' || motion.includes(one)),
  );
}

const isWarm = (type: SensorType) => type === 'temperature' || type === 'humidity';
const isMachine = (things: Thing[]) =>
  things.some((thing) => !thing.quiet && (thing.domain === 'switch' || classOf(thing) === 'power'));

const ranks = (measures: Measure[], chosen: Set<unknown>) => (one: Measure) => {
  const { id, device, domain } = one.thing;
  if (chosen.has(id)) return 0;
  if (one.type !== 'temperature') return 2;
  const isPaired = measures.some(({ thing, type }) => type === 'humidity' && device && thing.device === device);
  return isPaired ? 1 : domain === 'climate' ? 2 : 3;
};

export function planSensors({ things, byDevice, areas, prefs }: House): SensorPlan {
  const soc = new Set((prefs?.energy_sources ?? []).flatMap(({ stat_soc }) => (stat_soc ? [stat_soc] : [])));
  const machines = new Set([...byDevice].flatMap(([id, list]) => (isMachine(list) ? [id] : [])));
  const visible = [...things.values()].filter(({ hidden }) => !hidden);
  const measures = visible.flatMap((thing): Measure[] => {
    const type = thing.quiet ? undefined : typeOf(thing);
    return type
      ? [{ thing, type, inMachine: isWarm(type) && thing.domain !== 'climate' && machines.has(thing.device?.id ?? '') }]
      : [];
  });
  const grouped = Map.groupBy(measures, ({ thing }) => thing.device?.id ?? thing.id);
  const batteries = Map.groupBy(
    [...things.values()].filter((thing) => isOwnBattery(thing, soc)),
    ({ id, device }) => device?.id ?? id,
  );
  const shown: Measure[] = [];
  for (const group of grouped.values()) {
    const kept = thin(group).sort((a, b) => typeOrder.indexOf(a.type) - typeOrder.indexOf(b.type));
    for (const one of kept) one.short = kept.filter(({ type }) => type === one.type).length === 1;
    shown.push(...kept);
  }

  const flatBatteries: Thing[] = [];
  for (const [owner, found] of batteries) {
    const device = found[0]!.device;
    if (device && isRechargeable([...things.values()].filter((thing) => thing.device === device))) continue;
    const level = found
      .filter(({ domain }) => domain === 'sensor')
      .sort((a, b) => (amountOf(a.state) ?? 101) - (amountOf(b.state) ?? 101))[0];
    if (!level) {
      flatBatteries.push(...found);
      continue;
    }
    const first = shown.find(({ thing }) => (thing.device?.id ?? thing.id) === owner);
    if (first) first.battery = level;
    else shown.push({ thing: level, type: 'other', battery: level });
  }

  const chosen = new Set(areas.flatMap((area) => [area.temperature_entity_id, area.humidity_entity_id]));
  const rankOf = ranks(shown, chosen);
  const last = areas.length;
  for (const one of shown) one.order = (one.thing.place ?? last) * ROOM + rankOf(one);
  shown.sort((a, b) => a.order! - b.order!);
  return { measures: shown, flatBatteries };
}

function activeOf({ thing: { domain, state }, type }: Measure): boolean | undefined {
  if (!isKnown(state)) return undefined;
  if (type === 'lock') return lockOpen.has(state.s);
  if (type === 'alarm') return watching.test(state.s);
  if (domain === 'cover') return state.s !== 'closed';
  return domain === 'binary_sensor' ? state.s === 'on' : undefined;
}

const deviceName = ({ device }: Thing) => device?.name_by_user ?? device?.name ?? undefined;
const nameOf = ({ thing, type, short }: Measure) => {
  const owner = deviceName(thing);
  if (!owner || (type !== 'other' && !(short && thing.name.startsWith(owner)))) return thing.name;
  return owner;
};

export const sensorItems = ({ measures }: SensorPlan, degrees: string, link: (thing: Thing) => string): SensorItem[] =>
  measures.map((measure) => {
    const { thing, type, battery, inMachine, order } = measure;
    const { state, domain, id, room } = thing;
    const isClimate = domain === 'climate';
    return {
      id,
      name: nameOf(measure),
      link: link(thing),
      state: isGone(state) ? 'offline' : 'online',
      type,
      value: isClimate ? numberOf(state.a.current_temperature) : domain === 'sensor' ? amountOf(state) : undefined,
      unit: isClimate ? degrees : domain === 'sensor' ? state.a.unit_of_measurement : undefined,
      active: activeOf(measure),
      battery: battery && amountOf(battery.state),
      room: inMachine ? undefined : room,
      order: inMachine ? undefined : order,
      changedAt: changedAt(state),
    };
  });

const named = (thing: Thing) => deviceName(thing) ?? thing.name;

export const sensorIssues = (
  { measures, flatBatteries }: SensorPlan,
  link: (thing: Thing) => string,
): Draft<typeof issue>[] => [
  ...measures
    .filter(({ type, thing }) => type === 'alarm' && thing.state.s === 'triggered')
    .map(({ thing }) => ({
      id: `alarm/${thing.id}`,
      name: thing.name,
      why: 'The alarm was triggered',
      level: 'bad' as const,
      since: changedAt(thing.state) ?? 0,
      link: link(thing),
    })),
  ...flatBatteries
    .filter(({ state }) => state.s === 'on')
    .map((thing) => ({
      id: `battery/${thing.id}`,
      name: `Battery of ${named(thing)}`,
      why: 'The battery is low',
      level: 'look' as const,
      since: changedAt(thing.state) ?? 0,
      link: link(thing),
    })),
];
