import type { limits } from '@labstead/protocol';
import type { Format } from '../format';

export type Limit = keyof typeof limits;
export interface LimitRow {
  id: Limit;
  name: string;
  choices: number[];
  kinds: string[];
  text: (value: number, format: Format) => string;
}
const percent = (value: number) => `${value}%`;
const days = (value: number, format: Format) => format.plural(value, 'day');
const heat = (value: number, format: Format) => format.temperature(value);

export const limitRows: LimitRow[] = [
  { id: 'disk', name: 'Disk usage above', choices: [75, 85, 95], kinds: ['machine', 'pool'], text: percent },
  { id: 'memory', name: 'Memory usage above', choices: [80, 90, 95], kinds: ['machine'], text: percent },
  { id: 'heat', name: 'Temperature above', choices: [70, 80, 90], kinds: ['machine'], text: heat },
  { id: 'restarts', name: 'Restarts per day above', choices: [3, 5, 10], kinds: ['app'], text: String },
  { id: 'unused', name: 'Public app unused', choices: [30, 60, 90], kinds: ['route'], text: days },
  {
    id: 'full',
    name: 'Volume full within',
    choices: [4, 8, 12],
    kinds: ['volume'],
    text: (value, format) => format.plural(value, 'week'),
  },
  { id: 'volume', name: 'Volume usage above', choices: [80, 90, 95], kinds: ['volume'], text: percent },
  {
    id: 'waste',
    name: 'Unused data above',
    choices: [100, 250, 500],
    kinds: ['unused'],
    text: (value) => `${value} GB`,
  },
  { id: 'diskHeat', name: 'Disk temperature above', choices: [60, 70, 80], kinds: ['disk'], text: heat },
  { id: 'diskLife', name: 'Disk life below', choices: [10, 20, 30], kinds: ['disk'], text: percent },
  { id: 'quota', name: 'Plan usage above', choices: [70, 80, 90], kinds: ['quota'], text: percent },
  { id: 'certificate', name: 'Certificate expires in', choices: [7, 14, 30], kinds: ['certificate'], text: days },
  { id: 'battery', name: 'Battery below', choices: [10, 20, 30], kinds: ['sensor'], text: percent },
];
export const OFF = 'off';
export const optionsFor = ({ choices, text }: LimitRow, now: number | null, format: Format): [string, string][] => [
  ...(now === null || choices.includes(now) ? choices : [...choices, now].sort((a, b) => a - b)).map(
    (value): [string, string] => [String(value), text(value, format)],
  ),
  [OFF, 'Off'],
];
