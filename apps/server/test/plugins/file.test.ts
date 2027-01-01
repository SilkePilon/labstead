import { afterAll, beforeAll, expect, it } from 'vitest';
import type { FileSection } from '../../src/core.ts';
import { createService, type Service } from './service.ts';
import { alex, openSite, removeSite, type Site, whoIs } from './site.ts';

let site: Site;
let service: Service;
const section = (key: string): FileSection => site.sections.get(key)!;
const line = (...path: (string | number)[]) => path.length;
beforeAll(async () => {
  [site, service] = await Promise.all([openSite(), createService()]);
  await site.call('connections.save', { plugin: 'house', fields: { address: service.address, key: 'right' } });
  await site.until(() => site.ids('app').length === 2);
});
afterAll(async () => {
  await site.stop();
  await service.close();
  removeSite(site);
});

it('writes and reads plugins with their options', async () => {
  const plugins = section('plugins');
  expect(plugins.write()).toEqual(['house']);
  const read = plugins.read(['house (every 60s, keep 90 days)', 'clock (updates ask, alerts off)'], line);
  expect(read).toMatchObject({
    faults: [],
    changes: ['house to house (every 60s, keep 90 days)', 'clock (updates ask, alerts off): on'],
  });
  await read.apply(whoIs(alex));
  expect(site.core.plugins.state('house')).toMatchObject({ refresh: 60, keep: 90 });
  expect(site.core.plugins.state('clock')).toMatchObject({ on: true, updates: 'ask', alerts: false });
  expect(plugins.write()).toEqual(['clock (updates ask, alerts off)', 'house (every 60s, keep 90 days)']);
  const less = plugins.read(['house (every 60s, keep 90 days)'], line);
  expect(less.changes).toEqual(['clock: off']);
  await less.apply(whoIs(alex));
  expect(site.core.plugins.state('clock')?.on).toBe(false);
});

it('points at mistakes in the list of plugins', () => {
  const { faults } = section('plugins').read(['nope', 'house (often)'], line);
  expect(faults.map(({ text }) => text)).toEqual(['Unknown plugin “nope”', 'Unknown option “often”']);
});

it('writes and reads names, logos and hidden things', async () => {
  const names = section('names');
  expect(names.write()).toBeUndefined();
  const read = names.read({ web: 'Front (caddy)', 'machine/mini': 'Mini PC', db: '(hidden)' }, line);
  expect(read.faults).toEqual([]);
  await read.apply(whoIs(alex));
  expect(site.one('app', 'web')).toMatchObject({ name: 'Front', logo: 'caddy' });
  expect(site.one('machine', 'mini')?.name).toBe('Mini PC');
  expect(names.write()).toEqual({ web: 'Front (caddy)', db: '(hidden)', 'machine/mini': 'Mini PC' });
  const less = names.read({ web: 'Front (caddy)' }, line);
  expect(less.changes).toHaveLength(2);
  await less.apply(whoIs(alex));
  expect(names.write()).toEqual({ web: 'Front (caddy)' });
  expect(names.read({ ghost: 'x' }, line).faults[0]?.text).toBe('Unknown item “ghost”');
});
