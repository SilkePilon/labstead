import type { Draft, machine } from '@labstead/sdk';

export type Machine = Draft<typeof machine>;
export type Measured = Pick<
  Machine,
  'cpu' | 'load' | 'memoryUsed' | 'swapUsed' | 'swapSize' | 'download' | 'upload' | 'temperature'
>;
type Values = Map<string, number>;

const MIB = 2 ** 20;
const KILOBIT = 125;
const notWorking = new Set(['idle', 'iowait']);

const sum = (values: Iterable<number>) => [...values].reduce((total, value) => total + value, 0);
const times = (value: number | undefined, factor: number) =>
  value === undefined ? undefined : Math.abs(value) * factor;

export interface Source {
  context: string;
  aggregation: 'sum' | 'max';
  labels?: string;
  read(values: Values): number | undefined;
}

export const TEMPERATURE = 'system.hw.sensor.temperature.input';
export const PROCESSORS = ['coretemp', 'k10temp', 'zenpower', 'cpu_thermal', 'scpi_sensors', 'acpitz']
  .map((driver) => `driver:${driver}`)
  .join('|');

export const sources: Record<Exclude<keyof Measured, 'swapSize'>, Source> = {
  cpu: {
    context: 'system.cpu',
    aggregation: 'sum',
    read: (values) =>
      values.size === 0
        ? undefined
        : Math.min(100, sum([...values].filter(([name]) => !notWorking.has(name)).map(([, value]) => value))),
  },
  load: { context: 'system.load', aggregation: 'sum', read: (values) => values.get('load1') },
  memoryUsed: { context: 'system.ram', aggregation: 'sum', read: (values) => times(values.get('used'), MIB) },
  swapUsed: { context: 'mem.swap', aggregation: 'sum', read: (values) => times(values.get('used'), MIB) },
  download: { context: 'system.net', aggregation: 'sum', read: (values) => times(values.get('received'), KILOBIT) },
  upload: { context: 'system.net', aggregation: 'sum', read: (values) => times(values.get('sent'), KILOBIT) },
  temperature: {
    context: TEMPERATURE,
    aggregation: 'max',
    labels: PROCESSORS,
    read: (values) => (values.size === 0 ? undefined : Math.max(...values.values())),
  },
};

export function measure(contexts: Map<string, Values>): Measured {
  const read = (name: keyof typeof sources) => {
    const { context, read: pick } = sources[name];
    return pick(contexts.get(context) ?? new Map());
  };
  const swap = contexts.get('mem.swap');
  const swapSize = swap ? sum(swap.values()) * MIB : 0;
  return {
    cpu: read('cpu'),
    load: read('load'),
    memoryUsed: read('memoryUsed'),
    ...(swapSize > 0 && { swapUsed: read('swapUsed'), swapSize }),
    download: read('download'),
    upload: read('upload'),
  };
}
