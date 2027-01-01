import { afterEach, beforeEach, expect, it } from 'vitest';
import { asHostError } from '../../src/plugins/callbacks.ts';
import { Problem } from '../../src/problem.ts';
import { createService, type Service } from './service.ts';
import { openSite, removeSite, type Site } from './site.ts';

let site: Site;
let service: Service;
beforeEach(async () => {
  [site, service] = await Promise.all([openSite(), createService()]);
  await site.call('plugins.turn', { id: 'wing', on: true });
  await site.call('connections.save', { plugin: 'house', fields: { address: service.address, key: 'right' } });
  await site.until(() => site.connection('wing')?.state === 'connected');
});
afterEach(async () => {
  await site.stop();
  await service.close();
  removeSite(site);
});

it('turns on what it needs and uses that connection', async () => {
  expect(site.core.plugins.state('house')?.on).toBe(true);
  expect(site.connection('wing')).toMatchObject({ of: 'house', fields: {} });
  await site.until(() => site.one('app', 'web')?.file === '/stacks/web.yaml');
  expect(site.one('app', 'web')?.from.map(({ plugin }) => plugin)).toEqual(['house', 'wing']);
  await expect(site.call('connections.remove', { id: 'wing' })).rejects.toThrow('belongs to another connection');
});

it('runs commands on a machine through whoever offers it', async () => {
  await site.until(() => site.one('machine', 'mini'));
  await site.until(() => {
    site.core.plugins.refresh('wing', { collector: 'kernels' });
    return site.one('gitops', 'on-mini');
  });
  expect(site.one('gitops', 'on-mini')?.app).toBe('web');
  expect(service.asked.find(({ path }) => path === '/run')?.body).toContain('uname -r');
});

it.each([
  [403, 'denied'],
  [401, 'login'],
  [404, 'missing'],
  [500, 'service'],
])('tells a plugin why another one could not run its command: %i is %s', async (status, code) => {
  service.house.answers.set('/run', { status });
  await site.until(() => {
    site.core.plugins.refresh('wing', { collector: 'kernels' });
    return site.one('gitops', 'on-mini')?.path === `fault ${code}, fault ${code}`;
  });
});

it('gets one connection for every connection of the other plugin', async () => {
  const second = await createService();
  await site.call('connections.save', { plugin: 'house', fields: { address: second.address, key: 'right' } });
  await site.until(() => site.connection('wing-2')?.state === 'connected');
  expect(site.connection('wing-2')?.of).toBe('house-2');
  await site.call('connections.remove', { id: 'house-2' });
  expect(site.connection('wing-2')).toBeUndefined();
  await second.close();
});

it('is turned off together with what it needs', async () => {
  await site.until(() => site.ids('app').length === 2);
  await site.call('plugins.turn', { id: 'house', on: false });
  expect(site.core.plugins.state('wing')?.on).toBe(false);
  expect(site.connection('house')?.state).toBe('off');
  expect(site.ids('app')).toEqual([]);
  await site.call('plugins.turn', { id: 'wing', on: true });
  await site.until(() => site.ids('app').length === 2);
});

it('keeps the code of a fault, and gives one that plugins know to the rest', () => {
  const codeOf = (error: Problem) => (asHostError(error) as { code: string }).code;
  expect(codeOf(new Problem(504, 'timeout', 'x'))).toBe('timeout');
  expect(codeOf(new Problem(503, 'offline', 'x'))).toBe('connect');
  expect(codeOf(new Problem(500, 'box', 'x'))).toBe('service');
  const other = new Error('x');
  expect(asHostError(other)).toBe(other);
});
