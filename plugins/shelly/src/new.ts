import { callOf } from './request.ts';
import type { Measure, Meter, Output, Reading, Values, Wanted } from './shapes.ts';

const ADDED = 100;
const WATT_HOURS = 1000;
const outputs = ['switch', 'light', 'cct', 'rgb', 'rgbw', 'rgbcct'];

const numberOf = (value: unknown) => (typeof value === 'number' ? value : undefined);
const hexOf = (rgb: unknown) =>
  Array.isArray(rgb) && rgb.length === 3
    ? `#${rgb.map((part: number) => part.toString(16).padStart(2, '0')).join('')}`
    : undefined;
const isForLight = (config: Values, id: number) => /light/i.test(config.sys?.ui_data?.consumption_types?.[id] ?? '');

export function readNew(name: string, status: Values, config: Values): Reading {
  const entries = Object.entries(status).flatMap(([key, value]) => {
    const [component = '', id] = key.split(':');
    return id === undefined
      ? []
      : [{ key, component, id: Number(id), value: value as Values, setup: (config[key] ?? {}) as Values }];
  });
  const switched = entries.filter(({ component }) => outputs.includes(component));
  const called = (setup: Values, id: number, count: number) => setup.name || (count > 1 ? `${name} ${id + 1}` : name);

  const found = switched.map(({ key, component, id, value, setup }): Output => {
    const hasColor = component.startsWith('rgb');
    const hasWhite = component.includes('cct');
    const modes = [...(hasWhite ? (['temperature'] as const) : []), ...(hasColor ? (['color'] as const) : [])];
    const isWhite = value.mode === 'cct' || !hasColor;
    return {
      key,
      name: called(setup, id, switched.length),
      type: component === 'switch' && !isForLight(config, id) ? 'plug' : 'light',
      on: value.output === true,
      level: component === 'switch' ? undefined : numberOf(value.brightness),
      temperature: isWhite ? numberOf(value.ct) : undefined,
      color: isWhite ? undefined : hexOf(value.rgb),
      modes: modes.length > 0 ? modes : undefined,
    };
  });
  const meters = entries.flatMap(({ key, component, id, value, setup }): Meter[] => {
    if (component === 'em') {
      const total = numberOf(status[`emdata:${id}`]?.total_act);
      const power = numberOf(value.total_act_power);
      return power === undefined
        ? []
        : [{ key, name: setup.name || name, power, energy: total && total / WATT_HOURS, isMain: true }];
    }
    const power = numberOf(component === 'em1' ? value.act_power : value.apower);
    const total = numberOf(component === 'em1' ? status[`em1data:${id}`]?.total_act_energy : value.aenergy?.total);
    if (power === undefined) return [];
    const count = entries.filter((one) => one.component === component).length;
    return [
      { key, name: called(setup, id, count), power, energy: total === undefined ? undefined : total / WATT_HOURS },
    ];
  });
  const hasHumidity = entries.some(({ component }) => component === 'humidity');
  const measures = entries.flatMap(({ key, component, id, value }): Measure[] => {
    if (component === 'temperature' && (id >= ADDED || hasHumidity) && typeof value.tC === 'number')
      return [{ key, type: 'temperature', value: value.tC, unit: '°C' }];
    if (component === 'humidity' && typeof value.rh === 'number')
      return [{ key, type: 'humidity', value: value.rh, unit: '%' }];
    if (component === 'smoke') return [{ key, type: 'smoke', active: value.alarm === true }];
    if (component === 'flood') return [{ key, type: 'water', active: value.alarm === true }];
    return [];
  });
  return {
    outputs: found,
    meters,
    measures,
    battery: numberOf(status['devicepower:0']?.battery?.percent),
    available: status.sys?.available_updates?.stable?.version,
    rssi: numberOf(status.wifi?.rssi),
    isCable: Boolean(status.eth?.ip),
  };
}

const methods: Record<string, string> = {
  switch: 'Switch',
  light: 'Light',
  cct: 'CCT',
  rgb: 'RGB',
  rgbw: 'RGBW',
  rgbcct: 'RGBCCT',
};
export function pathForNew(key: string, { on, level, temperature, color }: Wanted): string {
  const [component = '', id] = key.split(':');
  const params: Record<string, unknown> = { id, on: on !== false && level !== 0 };
  if (params.on && component !== 'switch') {
    if (level !== undefined) params.brightness = Math.round(level);
    if (color) params.rgb = [1, 3, 5].map((place) => Number.parseInt(color.slice(place, place + 2), 16));
    else if (temperature !== undefined) params.ct = Math.round(temperature);
    if (component === 'rgbcct' && (color || temperature !== undefined)) params.mode = color ? 'rgb' : 'cct';
  }
  return callOf(`${methods[component]}.Set`, params);
}
