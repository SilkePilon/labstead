import type { Draft } from '@labstead/sdk';
import type { device, issue, sensor, update } from '@labstead/sdk/kinds';
import type { Bridge } from './bridge.ts';
import type { Expose, Values, ZigbeeDevice } from './shapes.ts';

type SensorType = Draft<typeof sensor>['type'];
export interface Lists {
  device: Draft<typeof device>[];
  sensor: Draft<typeof sensor>[];
  update: Draft<typeof update>[];
  issue: Draft<typeof issue>[];
}
type Link = (path: string) => string;

const numbers: Record<string, SensorType> = {
  temperature: 'temperature',
  local_temperature: 'temperature',
  humidity: 'humidity',
  co2: 'air',
  pm25: 'air',
  voc: 'air',
  voc_index: 'air',
  formaldehyd: 'air',
};
const signals: Record<string, SensorType> = {
  occupancy: 'motion',
  presence: 'motion',
  contact: 'door',
  water_leak: 'water',
  smoke: 'smoke',
  gas: 'smoke',
  carbon_monoxide: 'smoke',
};
const names: Record<string, string> = { temperature: '°C', humidity: '%' };

const MOST_LINK = 255;
const SEEN_IN_MS = 1e12;

const numberOf = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
const timeOf = (value: unknown) => {
  const time = typeof value === 'string' ? Date.parse(value) : typeof value === 'number' ? value : Number.NaN;
  return time > SEEN_IN_MS ? time : undefined;
};

const exposesOf = ({ definition }: ZigbeeDevice): Expose[] =>
  (definition?.exposes ?? []).flatMap((expose) => (expose.type === 'climate' ? (expose.features ?? []) : [expose]));

const isActive = ({ property, value_on }: Expose, value: unknown) =>
  property === 'contact' ? value === false : value === (value_on ?? true);

type ChangedAt = (name: string) => number | undefined;

function sensorsOf(one: ZigbeeDevice, values: Values, isOnline: boolean, at: ChangedAt, link: string) {
  const exposes = exposesOf(one);
  const battery = numberOf(values.battery);
  const found = new Map<string, Draft<typeof sensor>>();
  for (const expose of exposes) {
    const { property = '', type, unit, category } = expose;
    const shown = category ? undefined : type === 'binary' ? signals[property] : numbers[property];
    if (!shown || (shown === 'motion' && [...found.values()].some((other) => other.type === 'motion'))) continue;
    const value = values[property];
    found.set(property, {
      id: `${one.ieee_address}/${property}`,
      name: one.friendly_name,
      link,
      state: isOnline ? 'online' : 'offline',
      type: shown,
      value: type === 'binary' ? undefined : numberOf(value),
      unit: type === 'binary' ? undefined : (unit ?? names[shown]),
      active: type === 'binary' && typeof value === 'boolean' ? isActive(expose, value) : undefined,
      battery: found.size === 0 ? battery : undefined,
      changedAt: at(property),
    });
  }
  if (found.size === 0 && battery !== undefined)
    found.set('battery', {
      id: `${one.ieee_address}/battery`,
      name: one.friendly_name,
      link,
      state: isOnline ? 'online' : 'offline',
      type: 'other',
      value: battery,
      unit: '%',
      battery,
      changedAt: at('battery'),
    });
  return [...found.values()];
}

const states = { available: 'ready', scheduled: 'scheduled', updating: 'installing' } as const;

function updateOf(one: ZigbeeDevice, { update: firmware }: Values, link: string): Draft<typeof update>[] {
  if (!firmware || firmware.state === 'idle') return [];
  const [installed, available] = [firmware.installed_version, firmware.latest_version];
  if (installed == null || available == null) return [];
  return [
    {
      id: one.ieee_address,
      name: one.friendly_name,
      link,
      state: states[firmware.state],
      type: 'firmware',
      installed: String(installed),
      available: String(available),
      source: one.definition ? `${one.definition.vendor} ${one.definition.model}` : undefined,
      notes: firmware.latest_release_notes || undefined,
      progress: firmware.progress,
      undo: false,
    },
  ];
}

export function itemsOf(bridge: Bridge, page: Link): Lists {
  const lists: Lists = { device: [], sensor: [], update: [], issue: [] };
  for (const one of bridge.devices) {
    if (one.type === 'Coordinator' || one.disabled) continue;
    const values = bridge.values.get(one.friendly_name) ?? {};
    const isOnline = bridge.available.get(one.friendly_name) ?? true;
    const link = page(`/#/device/0/${one.ieee_address}/info`);
    const seenAt = timeOf(values.last_seen);
    const signal = numberOf(values.linkquality);
    const at: ChangedAt = (name) => bridge.changedAt.get(`${one.friendly_name}/${name}`);
    lists.device.push({
      id: one.ieee_address,
      name: one.friendly_name,
      link,
      state: isOnline ? 'online' : 'offline',
      type: 'smart',
      signal: signal === undefined ? undefined : Math.round((signal / MOST_LINK) * 100),
      os: one.definition ? `${one.definition.vendor} ${one.definition.model}` : one.model_id,
      version: one.software_build_id,
      lastSeenAt: seenAt,
    });
    lists.sensor.push(...sensorsOf(one, values, isOnline, at, link));
    lists.update.push(...updateOf(one, values, link));
    if (values.battery_low === true && values.battery === undefined)
      lists.issue.push({
        id: `battery/${one.ieee_address}`,
        name: `Battery of ${one.friendly_name}`,
        why: 'The battery is low',
        level: 'look',
        since: at('battery_low') ?? seenAt ?? Date.now(),
        link,
      });
  }
  return lists;
}
