import { mkdtempSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildAll } from '../../../../packages/kit/src/build/all.ts';
import { createService, type Service } from './service.ts';
import { openSite, removeSite, SHELF, type Site } from './site.ts';

let folder: string;
let site: Site;
let service: Service;
beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), 'labstead-built-'));
  await buildAll(SHELF, folder);
  [site, service] = await Promise.all([openSite({ folder, live: undefined }), createService()]);
});
afterAll(async () => {
  await site.stop();
  await service.close();
  removeSite(site);
  rmSync(folder, { recursive: true, force: true });
});

it('runs built plugins as the image does', async () => {
  expect(site.core.plugins.catalog().map(({ id }) => id)).toEqual(['chat', 'clock', 'house', 'radio', 'wing']);
  await site.call('connections.save', { plugin: 'house', fields: { address: service.address, key: 'right' } });
  await site.until(() => site.ids('app').length === 2);
  await site.stop();
  await buildAll(SHELF, folder, { version: '9.0.0' });
  site = await openSite({ folder, data: site.data });
  await site.until(() => site.ids('app').length === 2);
  expect(site.connection('house')?.state).toBe('connected');
});

it('takes a YAML plugin without the builder', async () => {
  const path = join(folder, 'pool.yaml');
  const collect = `collect:\n  now:\n    every: 30s\n    get: /now\n    items:\n      stat:\n        id: water\n        name: Water\n        value: '{.water}'\n`;
  const head = `id: pool\nname: Pool\nwhat: Water\nabout: Reads the pool.\ngroup: Home\nicon: temp\n`;
  await writeFile(
    path,
    `${head}connect:\n  fields:\n    address: { type: address }\n  test:\n    get: /now\n${collect}`,
  );
  expect(await site.call('plugins.add', { source: path })).toEqual({ id: 'pool' });
  service.house.answers.set('/now', { water: 21 });
  await site.call('connections.save', { plugin: 'pool', fields: { address: service.address } });
  await site.until(() => site.one('stat', 'water')?.value === 21);
});
