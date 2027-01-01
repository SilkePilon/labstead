import { readFile } from 'node:fs/promises';
import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { readOnly } from '../src/access.ts';

const folder = new URL('..', import.meta.url);
const open = async () =>
  openPlugin(folder, {
    answers: await fixture(new URL('./fixtures/server.json', import.meta.url)),
    fields: { address: 'https://service.example:8007', token: 'secret' },
  });

it('shows the server and its storage', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ version: '4.2.16' });
  const { platform, machine, volume } = await plugin.collect();
  expect(platform).toMatchObject([{ name: 'Proxmox Backup Server', state: 'online', version: '4.2.16' }]);
  expect(machine).toMatchObject([{ cpu: 12.5, memoryUsed: 2e9, diskSize: 1e11, hostnames: ['service.example'] }]);
  expect(volume).toMatchObject([
    { name: 'main', state: 'healthy', used: 5e11, size: 2e12 },
    { name: 'offsite', state: 'failed', problem: 'datastore is not mounted' },
  ]);
});

it('reads history and leaves out gaps', async () => {
  await using plugin = await open();
  const item = { id: 'main', name: 'main', kind: 'volume' };
  const points = await plugin.call('history.read', { item, field: 'used', from: 0, to: 2e12, step: 60_000 });
  expect(points).toEqual([
    [1798770000000, 4e11],
    [1798770120000, 5e11],
  ]);
});

it('says which role is missing', async () => {
  await using plugin = await open();
  plugin.answer('GET /api2/json/nodes/localhost/status', reply(403, 'permission check failed'));
  await expect(plugin.test()).rejects.toMatchObject({
    code: 'denied',
    message: 'The API token needs the role Audit on /',
  });
});

it('has the same command in the README', async () => {
  expect(await readFile(new URL('../README.md', import.meta.url), 'utf8')).toContain(readOnly);
});
