import { openPlugin, series } from '@labstead/kit/test';
import { describe, expect, it } from 'vitest';
import { onBattery, upsLabels, upsLive, upsMeasures, upsSeen } from '../src/queries.ts';
import { windowsOf } from '../src/ups.ts';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:9090' };
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;

type Row = [labels: Record<string, string>, value: number];
const asked = (query: string) => `GET /api/v1/query?query=${query}`;
const vector = (...list: Row[]) => ({
  status: 'success',
  data: { resultType: 'vector', result: list.map(([metric, value]) => ({ metric, value: [1, String(value)] })) },
});
const matrix = (...lines: [labels: object, points: [time: number, value: number][]][]) => ({
  data: {
    resultType: 'matrix',
    result: lines.map(([metric, points]) => ({
      metric,
      values: points.map(([time, value]) => [Math.round(time / 1000), String(value)]),
    })),
  },
});
const rows = (own: Record<string, string>, values: Record<string, number>, flags: Row[] = []): Row[] => [
  ...Object.entries(values).map(([name, value]): Row => [{ __name__: name, ...own }, value]),
  ...flags.map(([labels, value]): Row => [{ ...own, ...labels }, value]),
];

const nut = { job: 'nut', instance: '192.0.2.5:3493', ups: 'apc' };
const nutInfo: Row = [
  {
    ...{ __name__: 'nut_ups_info', ...nut, description: 'APC UPS', driver: 'usbhid-ups', type: 'ups' },
    ...{ manufacturer: 'American Power Conversion', model: 'Back-UPS BX1600MI' },
  },
  1,
];
const nutStates = (on: string): Row[] =>
  ['OL', 'OB', 'LB', 'CHRG', 'RB', 'OFF'].map((status) => [
    { __name__: 'nut_ups_status', status },
    Number(on.split(' ').includes(status)),
  ]);
const nutRows = (on = 'OL', more: Record<string, number> = {}) => [
  nutInfo,
  ...rows(
    nut,
    {
      nut_battery_charge: 1,
      nut_battery_runtime_seconds: 2096,
      nut_input_volts: 228,
      nut_input_voltage_volts: 228,
      nut_load: 0.04,
      nut_real_power_nominal_watts: 900,
      nut_status: 1,
      ...more,
    },
    nutStates(on),
  ),
];
const open = (live: Row[], { seen = live, ...more }: Record<string, unknown> & { seen?: Row[] } = {}) =>
  openPlugin(folder, {
    answers: {
      [asked(upsSeen)]: vector(...seen),
      [asked(upsLive)]: vector(...live),
      'GET /api/v1/query_range': matrix(),
      ...more,
    },
    fields,
  });

describe('a UPS in Prometheus', () => {
  it('comes from the NUT exporter of HON95', async () => {
    await using plugin = await open(nutRows());
    const { ups, issue, event } = await plugin.collect('ups');
    expect(ups).toEqual([
      expect.objectContaining({
        id: 'nut/192.0.2.5:3493/apc',
        name: 'APC UPS',
        model: 'APC Back-UPS BX1600MI',
        state: 'online',
        onBattery: false,
        charge: 100,
        load: 4,
        power: 36,
        runtime: 2_096_000,
        input: 228,
        places: ['192.0.2.5:3493/apc'],
      }),
    ]);
    expect([issue ?? [], event ?? []]).toEqual([[], []]);
  });

  it('comes from an older one, with only a number for the state', async () => {
    const old = rows(nut, { nut_battery_charge: 0.2, nut_load: 0.5, nut_status: 2 });
    await using plugin = await open(old);
    const { ups } = await plugin.collect('ups');
    expect(ups).toMatchObject([{ name: 'apc', state: 'online', onBattery: true, charge: 20, load: 50 }]);
  });

  it('comes from the NUT exporter of DRuggeri, also without a name', async () => {
    const own = { job: 'ups', instance: 'nut-exporter:9199' };
    const info: Row = [
      { __name__: 'network_ups_tools_device_info', ...own, mfr: 'EATON', model: 'Ellipse PRO 850', serial: 'P307' },
      1,
    ];
    const flags = ['OL', 'CHRG', 'OB', 'RB'].map(
      (flag): Row => [{ __name__: 'network_ups_tools_ups_status', flag }, Number(flag !== 'OB')],
    );
    const live = [info, ...rows(own, { network_ups_tools_battery_charge: 87, network_ups_tools_ups_load: 31 }, flags)];
    await using plugin = await open(live);
    const { ups, issue } = await plugin.collect('ups');
    expect(ups).toMatchObject([
      { name: 'EATON Ellipse PRO 850', serial: 'P307', charge: 87, load: 31, state: 'online' },
    ]);
    expect(issue).toMatchObject([{ why: 'The battery has to be replaced', level: 'look' }]);
  });

  it('comes from the apcupsd exporter', async () => {
    const own = { job: 'apcupsd', instance: 'nas:9162', ups: 'bar' };
    const info = (status: string): Row => [
      { __name__: 'apcupsd_info', ...own, hostname: 'foo', model: 'Back-UPS ES 700G', status },
      1,
    ];
    const values = rows(own, {
      apcupsd_battery_charge_percent: 96,
      apcupsd_battery_time_left_seconds: 120,
      apcupsd_line_volts: 0,
      apcupsd_nominal_power_watts: 405,
      apcupsd_ups_load_percent: 16,
    });
    await using plugin = await open([info('ONBATT LOWBATT'), ...values]);
    const { ups, issue } = await plugin.collect('ups');
    expect(ups).toMatchObject([
      { name: 'Back-UPS ES 700G', onBattery: true, charge: 96, runtime: 120_000, power: 64.8 },
    ]);
    expect(issue).toMatchObject([{ level: 'bad', why: 'The battery is almost empty' }]);
    plugin.answer(asked(upsLive), vector(info('COMMLOST'), ...values));
    expect((await plugin.collect('ups')).ups).toMatchObject([{ state: 'offline' }]);
  });

  it('gets the name of the UPS when several are the same model', async () => {
    const second = nutRows().map(([labels, value]): Row => [{ ...labels, ups: 'rack' }, value]);
    await using plugin = await open([...nutRows(), ...second]);
    const { ups } = await plugin.collect('ups');
    expect(ups!.map(({ name }) => name)).toEqual(['APC UPS apc', 'APC UPS rack']);
  });

  it('is offline when its exporter stops, and no target is down for it as well', async () => {
    const target = { job: nut.job, instance: nut.instance };
    await using plugin = await open([], {
      ...{ seen: nutRows(), [asked('up')]: vector([target, 0]) },
      'GET /api/v1/targets?state=active': { data: { activeTargets: [] } },
      'GET /api/v1/query': vector(),
    });
    const { ups } = await plugin.collect('ups');
    expect(ups).toMatchObject([{ id: 'nut/192.0.2.5:3493/apc', name: 'APC UPS', state: 'offline', charge: 100 }]);
    expect((await plugin.collect('targets')).issue ?? []).toEqual([]);
  });

  it('is gone when Prometheus does not ask for it anymore', async () => {
    await using plugin = await open([], {
      seen: nutRows(),
      [asked('up')]: vector([{ job: 'other', instance: 'x' }, 1]),
    });
    expect((await plugin.collect('ups')).ups ?? []).toEqual([]);
  });

  it('costs one question when there is none', async () => {
    await using plugin = await openPlugin(folder, { answers: { [asked(upsSeen)]: vector() }, fields });
    expect((await plugin.collect('ups')).ups ?? []).toEqual([]);
  });
});

describe('power outages', () => {
  const now = Math.floor(Date.now() / MINUTE) * MINUTE;
  const at = (ago: number) => now - ago;

  it('are read from the history the first time, and followed after that', async () => {
    const begin = at(3 * DAY);
    const rough = matrix([
      nut,
      [
        [begin - 30 * MINUTE, 0],
        [begin + 20 * MINUTE, 1],
        [begin + 50 * MINUTE, 0],
      ],
    ]);
    const fine = matrix([
      nut,
      [
        [begin - MINUTE, 0],
        [begin, 1],
        [begin + 5 * MINUTE, 1],
        [begin + 6 * MINUTE, 0],
      ],
    ]);
    await using plugin = await open(nutRows(), { 'GET /api/v1/query_range': series(rough, fine) });
    const first = await plugin.collect('ups');
    expect(first.event).toMatchObject([
      { name: 'APC UPS', type: 'outage', at: begin - 30_000, endedAt: begin + 5 * MINUTE, reason: 'Power outage' },
    ]);
    plugin.answer(asked(upsLive), vector(...nutRows('OB', { nut_battery_charge: 0.8 })));
    const second = await plugin.collect('ups');
    expect(second.ups).toMatchObject([{ onBattery: true, charge: 80 }]);
    expect(second.event).toHaveLength(2);
    expect(second.event![1]).not.toHaveProperty('endedAt');
    plugin.answer(asked(upsLive), vector(...nutRows()));
    const third = await plugin.collect('ups');
    expect(third.event![1].endedAt).toBeGreaterThan(third.event![1].at - 1);
  });

  it('go on without the history when it cannot be read', async () => {
    await using plugin = await open(nutRows('OB LB'), { 'GET /api/v1/query_range': '<html></html>' });
    const { event } = await plugin.collect('ups');
    expect(event).toHaveLength(1);
  });

  it('join readings that lie close together', () => {
    const points: [number, number][] = [
      [0, 0],
      [10, 1],
      [20, 1],
      [30, 0],
      [40, 1],
      [90, 1],
    ];
    expect(windowsOf(points, 20)).toEqual([
      [10, 40],
      [90, 90],
    ]);
    expect(windowsOf([], 20)).toEqual([]);
  });
});

it('gives the history of a UPS for each exporter', async () => {
  const range = { from: 1_798_800_000_000, to: 1_798_800_120_000, step: 60_000 };
  const key = (query: string) => `GET /api/v1/query_range?query=${query}&start=1798800000&end=1798800120&step=60`;
  const own = upsLabels(nut);
  expect(own).toBe('job="nut",instance="192.0.2.5:3493",ups="apc"');
  await using plugin = await open(nutRows(), {
    [key(upsMeasures.charge!(own, '300s'))]: matrix([{}, [[1_798_800_060_000, 99.5]]]),
  });
  const read = (id: string, field: string) =>
    plugin.call('history.read', { item: { kind: 'ups', id }, field, ...range });
  expect(await read('nut/192.0.2.5:3493/apc', 'charge')).toEqual([[1_798_800_060_000, 99.5]]);
  expect(await read('nut/192.0.2.5:3493/apc', 'runtime')).toEqual([]);
  expect(await read('nut/192.0.2.5:3493/gone', 'charge')).toEqual([]);
  expect(onBattery(own)).toContain('nut_ups_status{status="OB",job="nut"');
});
