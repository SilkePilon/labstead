import type { Measure, Meter, Output, Reading, Values, Wanted } from './shapes.ts';

const WATT_MINUTES = 60_000;
const WATT_HOURS = 1000;

const numberOf = (value: unknown) => (typeof value === 'number' ? value : undefined);

export function readOld(name: string, status: Values, settings: Values): Reading {
  const called = (own: string | null | undefined, place: number, count: number) =>
    own || (count > 1 ? `${name} ${place + 1}` : name);
  const relays = (status.relays ?? []) as Values[];
  const lights = (status.lights ?? []) as Values[];
  const isRoller = settings.mode === 'roller';
  const outputs: Output[] = [
    ...(isRoller ? [] : relays).map((relay, place): Output => {
      const setup = settings.relays?.[place] ?? {};
      return {
        key: `relay/${place}`,
        name: called(setup.name, place, relays.length),
        type: /light|lamp/i.test(setup.appliance_type ?? '') ? 'light' : 'plug',
        on: relay.ison === true,
      };
    }),
    ...lights
      .filter(({ mode }) => mode !== 'color')
      .map(
        (light, place): Output => ({
          key: `light/${place}`,
          name: called(settings.lights?.[place]?.name, place, lights.length),
          type: 'light',
          on: light.ison === true,
          level: numberOf(light.brightness),
          temperature: numberOf(light.temp) || undefined,
          modes: light.temp ? ['temperature'] : undefined,
        }),
      ),
  ];
  const count = (status.meters ?? []).length;
  const hasMains = (status.emeters ?? []).length > 0;
  const mains = (status.emeters ?? []) as Values[];
  const sum = (field: string) => mains.reduce((total, meter) => total + (numberOf(meter[field]) ?? 0), 0);
  const isThreePhase = mains.length === 3;
  const meters: Meter[] = hasMains
    ? isThreePhase
      ? [{ key: 'emeters', name, power: sum('power'), energy: sum('total') / WATT_HOURS, isMain: true }]
      : mains.map((meter, place) => ({
          key: `emeter/${place}`,
          name: called(settings.emeters?.[place]?.name, place, mains.length),
          power: numberOf(meter.power) ?? 0,
          energy: (numberOf(meter.total) ?? 0) / WATT_HOURS,
        }))
    : ((status.meters ?? []) as Values[]).flatMap((meter, place) =>
        meter.is_valid === false || numberOf(meter.power) === undefined
          ? []
          : [
              {
                key: `meter/${place}`,
                name: called(settings.relays?.[place]?.name, place, count),
                power: meter.power,
                energy: meter.total === undefined ? undefined : meter.total / WATT_MINUTES,
              },
            ],
      );
  const added = Object.entries((status.ext_temperature ?? {}) as Record<string, Values>);
  const measures: Measure[] = [
    ...((status.hum || status.sensor || status.flood !== undefined) && typeof status.tmp?.value === 'number'
      ? [{ key: 'temperature', type: 'temperature' as const, value: status.tmp.tC ?? status.tmp.value, unit: '°C' }]
      : []),
    ...added.flatMap(([id, { tC }]) =>
      typeof tC === 'number' ? [{ key: `temperature/${id}`, type: 'temperature' as const, value: tC, unit: '°C' }] : [],
    ),
    ...(typeof status.hum?.value === 'number'
      ? [{ key: 'humidity', type: 'humidity' as const, value: status.hum.value, unit: '%' }]
      : []),
    ...(typeof status.sensor?.motion === 'boolean'
      ? [{ key: 'motion', type: 'motion' as const, active: status.sensor.motion }]
      : []),
    ...(status.sensor?.state ? [{ key: 'door', type: 'door' as const, active: status.sensor.state === 'open' }] : []),
    ...(typeof status.flood === 'boolean' ? [{ key: 'flood', type: 'water' as const, active: status.flood }] : []),
    ...(typeof status.smoke === 'boolean' ? [{ key: 'smoke', type: 'smoke' as const, active: status.smoke }] : []),
  ];
  return {
    outputs,
    meters,
    measures,
    battery: numberOf(status.bat?.value),
    available: status.update?.has_update ? status.update.new_version : undefined,
    rssi: numberOf(status.wifi_sta?.rssi),
  };
}

export function pathForOld(key: string, { on, level, temperature }: Wanted): string {
  if (on === false || level === 0) return `/${key}?turn=off`;
  const more = key.startsWith('light')
    ? [
        ...(level === undefined ? [] : [`brightness=${Math.round(level)}`]),
        ...(temperature === undefined ? [] : [`temp=${Math.round(temperature)}`]),
      ]
    : [];
  return `/${key}?${['turn=on', ...more].join('&')}`;
}

export const versionOf = (firmware: string | undefined) => /v?(\d+\.\d+[^@]*)/.exec(firmware ?? '')?.[1] ?? firmware;
