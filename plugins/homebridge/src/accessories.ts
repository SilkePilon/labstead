import { type Draft, HttpError } from '@labstead/sdk';
import type { light, sensor } from '@labstead/sdk/kinds';
import { type BridgeLab, pageAt } from './options.ts';

type SensorType = Draft<typeof sensor>['type'];
interface Accessory {
  uniqueId: string;
  type: string;
  serviceName: string;
  serviceCharacteristics: { type: string; canWrite?: boolean }[];
  values: Record<string, number | boolean | string | null | undefined>;
}
interface Room {
  name: string;
  isDefault?: boolean;
  services: { uniqueId: string; customName?: string; hidden?: boolean }[];
}
export interface Wanted {
  on?: boolean;
  level?: number;
  temperature?: number;
  color?: string;
}

const measures: Record<string, [type: SensorType, value: string, unit?: string]> = {
  TemperatureSensor: ['temperature', 'CurrentTemperature', '°C'],
  Thermostat: ['temperature', 'CurrentTemperature', '°C'],
  HumiditySensor: ['humidity', 'CurrentRelativeHumidity', '%'],
  CarbonDioxideSensor: ['air', 'CarbonDioxideLevel', 'ppm'],
  MotionSensor: ['motion', 'MotionDetected'],
  OccupancySensor: ['motion', 'OccupancyDetected'],
  ContactSensor: ['door', 'ContactSensorState'],
  GarageDoorOpener: ['door', 'CurrentDoorState'],
  LeakSensor: ['water', 'LeakDetected'],
  SmokeSensor: ['smoke', 'SmokeDetected'],
  CarbonMonoxideSensor: ['smoke', 'CarbonMonoxideDetected'],
  LockMechanism: ['lock', 'LockCurrentState'],
};
const GARAGE_CLOSED = 1;
const SECURED = 1;
const MIRED = 1_000_000;

const numberOf = (value: unknown) => (typeof value === 'number' ? value : undefined);
const isActive = (type: string, value: unknown) =>
  type === 'GarageDoorOpener' ? value !== GARAGE_CLOSED : type === 'LockMechanism' ? value !== SECURED : Boolean(value);

export const toHex = (hue: number, saturation: number) => {
  const strength = saturation / 100;
  const part = (shift: number) => {
    const place = (shift + hue / 60) % 6;
    return Math.round(255 * (1 - strength * Math.max(0, Math.min(place, 4 - place, 1))));
  };
  return `#${[5, 3, 1].map((shift) => part(shift).toString(16).padStart(2, '0')).join('')}`;
};
export const toHue = (color: string): [hue: number, saturation: number] => {
  const [red, green, blue] = [1, 3, 5].map((place) => Number.parseInt(color.slice(place, place + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const high = Math.max(red, green, blue);
  const spread = high - Math.min(red, green, blue);
  if (!spread) return [0, 0];
  const turn =
    high === red
      ? ((green - blue) / spread + 6) % 6
      : high === green
        ? (blue - red) / spread + 2
        : (red - green) / spread + 4;
  return [Math.round(turn * 60), Math.round((spread / high) * 100)];
};

export async function collectAccessories(lab: BridgeLab) {
  const [all, rooms] = await Promise.all([
    lab.get<Accessory[]>('/api/accessories').catch((error: unknown) => {
      if (error instanceof HttpError && error.status === 400) return [];
      throw error;
    }),
    lab.get<Room[]>('/api/accessories/layout'),
  ]);
  const placed = new Map(
    rooms.flatMap(({ name, isDefault, services }, order) =>
      services.map(
        ({ uniqueId, customName, hidden }) =>
          [uniqueId, { room: isDefault ? undefined : name, order, customName, hidden }] as const,
      ),
    ),
  );
  const lists: { light: Draft<typeof light>[]; sensor: Draft<typeof sensor>[] } = { light: [], sensor: [] };
  const link = pageAt(lab, '/accessories');
  for (const { uniqueId, type, serviceName, values, serviceCharacteristics } of all) {
    const { room, order, customName, hidden } = placed.get(uniqueId) ?? {};
    if (hidden) continue;
    const base = { id: uniqueId, name: customName || serviceName, link, room, order, state: 'online' as const };
    const measure = measures[type];
    if (measure) {
      const [kind, field, unit] = measure;
      const value = values[field];
      if (value === undefined || value === null) continue;
      lists.sensor.push({
        ...base,
        type: kind,
        ...(unit ? { value: numberOf(value), unit } : { active: isActive(type, value) }),
        battery: numberOf(values.BatteryLevel),
      });
    } else if (type === 'Lightbulb' || type === 'Outlet') {
      const has = (name: string) => serviceCharacteristics.some((one) => one.type === name);
      const saturation = numberOf(values.Saturation) ?? 0;
      const mired = numberOf(values.ColorTemperature);
      const modes = [
        ...(has('ColorTemperature') ? (['temperature'] as const) : []),
        ...(has('Hue') ? (['color'] as const) : []),
      ];
      const isColored = has('Hue') && saturation > 0;
      lists.light.push({
        ...base,
        type: type === 'Outlet' ? 'plug' : 'light',
        on: Boolean(values.On),
        level: has('Brightness') ? numberOf(values.Brightness) : undefined,
        modes: modes.length > 0 ? modes : undefined,
        color: isColored ? toHex(numberOf(values.Hue) ?? 0, saturation) : undefined,
        temperature: !isColored && mired ? Math.round(MIRED / mired) : undefined,
      });
    }
  }
  return lists;
}

export function changesFor({
  on,
  level,
  temperature,
  color,
}: Wanted): [characteristic: string, value: number | boolean][] {
  if (on === false || level === 0) return [['On', false]];
  const [hue, saturation] = color ? toHue(color) : [];
  return [
    ['On', true],
    ...(level === undefined ? [] : [['Brightness', Math.round(level)] as [string, number]]),
    ...(hue === undefined
      ? []
      : ([
          ['Hue', hue],
          ['Saturation', saturation!],
        ] as [string, number][])),
    ...(temperature === undefined || color
      ? []
      : [['ColorTemperature', Math.round(MIRED / temperature)] as [string, number]]),
  ];
}

export async function setLight(lab: BridgeLab, id: string, wanted: Wanted): Promise<void> {
  for (const [characteristicType, value] of changesFor(wanted))
    await lab.put(`/api/accessories/${encodeURIComponent(id)}`, { characteristicType, value });
  lab.refresh('accessories');
}
