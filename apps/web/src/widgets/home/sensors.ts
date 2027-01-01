import type { Format } from '../../format';
import type { ItemOf } from '../../live/kinds';
import type { IconName } from '../../ui/icon';

export type Sensor = ItemOf<'sensor'>;
export const sensorIcon: Record<Sensor['type'], IconName> = {
  temperature: 'thermometer',
  humidity: 'humid',
  air: 'wind',
  light: 'sun',
  power: 'power',
  motion: 'activity',
  door: 'door',
  water: 'drop',
  smoke: 'alert',
  lock: 'lock',
  alarm: 'shield',
  other: 'chart',
};
const words: Partial<Record<Sensor['type'], [on: string, off: string]>> = {
  motion: ['Motion', 'Clear'],
  door: ['Open', 'Closed'],
  water: ['Leak', 'Dry'],
  smoke: ['Smoke', 'Clear'],
  lock: ['Unlocked', 'Locked'],
  alarm: ['Armed', 'Disarmed'],
};
export const wordOf = ({ type, active }: Sensor) => (words[type] ?? ['On', 'Off'])[active ? 0 : 1]!;

const short = (value: number) =>
  Math.abs(value) >= 100 ? Math.round(value).toLocaleString('en-US') : String(+value.toFixed(1));
const isFahrenheit = (unit: string | undefined) => /^°?f/i.test(unit ?? '');
export const inDegrees = (value: number, unit: string | undefined, format: Format) => {
  const celsius = isFahrenheit(unit) ? (value - 32) / 1.8 : value;
  return format.degree === '°F' ? celsius * 1.8 + 32 : celsius;
};
export function readingOf(sensor: Sensor, format: Format, value = sensor.value): [value: string, unit: string] {
  if (value === undefined) return [sensor.active === undefined ? '–' : wordOf(sensor), ''];
  if (sensor.type === 'temperature') return [inDegrees(value, sensor.unit, format).toFixed(1), format.degree];
  return [short(value), sensor.unit ?? ''];
}
export const readingText = (sensor: Sensor, format: Format) => format.join(readingOf(sensor, format));
