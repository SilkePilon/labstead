import { openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { type Site, siteItems, wanted } from '../src/site.ts';

const folder = new URL('..', import.meta.url);
const car = {
  title: 'Carport',
  mode: 'smart',
  connected: true,
  charging: true,
  power: 11_040,
  vehicle: 'Blue car',
  soc: 46,
  limit: 80,
  energy: 2500,
  left: 600,
  total: 1234.5,
};
const site: Site = {
  version: '0.322.0',
  title: 'Alex',
  home: 600,
  solar: 989.8,
  battery: { soc: 69.5 },
  batterySoc: null,
  share: 12.5,
  points: [
    car,
    { title: '', mode: 'off', connected: false, soc: 62, power: 0 },
    { title: 'Heat pump', heats: true, power: 1000 },
  ],
};
const key = `GET /api/state?jq=${encodeURIComponent(wanted)}`;
const open = (answers: Record<string, unknown> = {}) =>
  openPlugin(folder, {
    answers: { [key]: site, ...answers },
    fields: { address: 'http://192.0.2.10:7070' },
  });

it('tells who it is', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Alex', version: '0.322.0' });
});

it('says that something else answers', async () => {
  await using plugin = await open({ [key]: { version: null } });
  await expect(plugin.test()).rejects.toThrow('There is no evcc at this address');
});

it('sets the charge mode', async () => {
  await using plugin = await open({
    'POST /api/loadpoints/1/mode/now': reply(200, '"now"'),
    'POST /api/loadpoints/1/mode/pv': reply(200, '"smart"'),
  });
  await plugin.collect();
  await plugin.act('setMode', 'chargePoint:1', { mode: 'fast' });
  await plugin.act('setMode', 'chargePoint:1', { mode: 'solar' });
  expect(plugin.changes).toHaveLength(2);
}, 10_000);

it('shows charging points, and leaves heat pumps to the meters', () => {
  const { chargePoint, powerMeter } = siteItems(site, '');
  expect(chargePoint).toMatchObject([
    {
      id: '1',
      state: 'charging',
      mode: 'solar',
      vehicle: 'Blue car',
      charge: 46,
      limit: 80,
      energy: 2.5,
      timeLeft: 600_000,
    },
    { name: 'Charging point 2', state: 'free', mode: 'off', charge: undefined, vehicle: undefined },
  ]);
  expect(powerMeter).toMatchObject([
    { id: 'home', name: 'Alex', power: 12_640, measures: 'total' },
    { id: '1', power: 11_040, energy: 1234.5, within: 'home' },
    { id: '2', power: 0 },
    { name: 'Heat pump', power: 1000 },
  ]);
});

it('shows sun and battery of new and old versions', () => {
  expect(siteItems(site, '').stat).toMatchObject([
    { id: 'solar', value: 990 },
    { id: 'battery', value: 70 },
    { id: 'share', value: 13 },
  ]);
  const old = siteItems({ ...site, battery: [], batterySoc: 40 }, '');
  expect(old.stat.find(({ id }) => id === 'battery')).toMatchObject({ value: 40 });
});

it('survives the first seconds, when nothing is known', () => {
  const empty = { version: '0.322.0', home: null, solar: null, battery: null, share: null, points: null };
  expect(siteItems(empty, '')).toEqual({ chargePoint: [], powerMeter: [], stat: [] });
});
