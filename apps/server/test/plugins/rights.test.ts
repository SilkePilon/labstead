import { mkdtempSync, rmSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createService, type Service } from './service.ts';
import { openSite, removeSite, type Site } from './site.ts';

let site: Site;
let service: Service;
let work: string;
beforeEach(async () => {
  work = mkdtempSync(join(tmpdir(), 'labstead-own-'));
  [site, service] = await Promise.all([openSite(), createService()]);
  service.house.key = null;
});
afterEach(async () => {
  await site.stop();
  await service.close();
  removeSite(site);
  rmSync(work, { recursive: true, force: true });
});

const source = ({ version = 1, more = '', reach = '[]' } = {}) => `
import { definePlugin, stat } from '@labstead/sdk';
export default definePlugin({
  id: 'pond', name: 'Pond', what: 'Fish', about: 'Counts fish.', group: 'Home', icon: 'drop', version: '${version}.0.0',
  reach: ${reach},
  provides: { stat },
  collect: { fish: { every: '30s', gives: ['stat'], run: async () => ({ stat: { id: 'fish', name: 'Fish', value: ${version} } }) } },
  actions: { feed: { name: 'Feed', permission: 'devices', run: async (_lab) => 'fed' }, ${more} },
});`;
const folder = async (text: string) => {
  const path = join(work, 'pond');
  await mkdir(path, { recursive: true });
  await writeFile(join(path, 'plugin.ts'), text);
  return path;
};
const fish = () => site.one('stat', 'fish')?.value;
const save = (text: string) => writeFile(join(site.data, 'plugins', 'pond', 'plugin.ts'), text);
const feed = { action: 'pond.feed', input: {} };

describe('an own plugin', () => {
  it('can only read until more is allowed', async () => {
    expect(await site.call('plugins.add', { source: await folder(source()) })).toEqual({ id: 'pond' });
    await site.call('plugins.turn', { id: 'pond', on: true });
    await site.until(() => fish() === 1);
    expect(site.core.plugins.state('pond')).toMatchObject({ rights: { feed: 'block' }, updates: 'ask' });
    await expect(site.call('actions.run', feed)).rejects.toMatchObject({ code: 'blocked' });
    await expect(site.call('plugins.rights', { id: 'pond', rights: { fly: 'allow' } })).rejects.toThrow('no right fly');
    await site.call('plugins.rights', { id: 'pond', rights: { feed: 'allow' } });
    const task = await site.call('actions.run', feed);
    expect((await site.core.tasks.wait(task.id)).result).toBe('fed');
  });

  it('is renewed when its file changes, but asks before it gets new rights', async () => {
    await site.call('plugins.add', { source: await folder(source()) });
    await site.call('plugins.turn', { id: 'pond', on: true });
    await site.call('plugins.settings', { id: 'pond', updates: 'auto' });
    await site.until(() => fish() === 1);
    await save(source({ version: 2 }));
    await site.until(() => fish() === 2);
    const drain = `drain: { name: 'Drain', permission: 'delete', run: async (_lab) => {} }`;
    await save(source({ version: 3, more: drain, reach: `['fish.example.com']` }));
    const waiting = await site.until(() => site.core.plugins.state('pond')?.waiting);
    expect(waiting).toEqual({ version: '3.0.0', rights: ['Drain', 'Connect to fish.example.com'] });
    expect(fish()).toBe(2);
    await site.call('plugins.accept', { id: 'pond', rights: { drain: 'ask' } });
    await site.until(() => fish() === 3);
    expect(site.core.plugins.state('pond')?.waiting).toBeUndefined();
    expect(site.core.plugins.state('pond')?.rights).toEqual({ feed: 'block', drain: 'ask' });
  });

  it('stays at the installed version when new rights are declined, until the next version', async () => {
    await site.call('plugins.add', { source: await folder(source()) });
    await site.call('plugins.turn', { id: 'pond', on: true });
    await site.until(() => fish() === 1);
    await expect(site.call('plugins.decline', { id: 'pond' })).rejects.toThrow('no update to decline');
    const drain = `drain: { name: 'Drain', permission: 'delete', run: async (_lab) => {} }`;
    await save(source({ version: 2, more: drain }));
    await site.until(() => site.core.plugins.state('pond')?.waiting);
    await site.call('plugins.decline', { id: 'pond' });
    expect(site.core.plugins.state('pond')).toMatchObject({
      version: '1.0.0',
      waiting: { version: '2.0.0', rights: ['Drain'], declined: true },
    });
    expect(site.core.plugins.state('pond')).not.toHaveProperty('declined');
    await save(source({ version: 3, more: drain }));
    await site.until(() => site.core.plugins.state('pond')?.waiting?.version === '3.0.0');
    expect(site.core.plugins.state('pond')?.waiting?.declined).toBeUndefined();
    expect(fish()).toBe(1);
  });

  it('keeps running the old version after a restart while the new one waits', async () => {
    await site.call('plugins.add', { source: await folder(source()) });
    await site.call('plugins.turn', { id: 'pond', on: true });
    await site.until(() => fish() === 1);
    await site.stop();
    await save(source({ version: 2 }));
    site = await openSite({ data: site.data });
    await site.until(() => fish() === 1);
    expect(site.core.plugins.state('pond')).toMatchObject({
      version: '1.0.0',
      waiting: { version: '2.0.0', rights: [] },
    });
  });

  it('keeps the last good version when a change does not build', async () => {
    await site.call('plugins.add', { source: await folder(source()) });
    await site.call('plugins.turn', { id: 'pond', on: true });
    await site.until(() => fish() === 1);
    await save('this is not code');
    await site.until(() => site.core.plugins.state('pond')?.fault);
    expect(fish()).toBe(1);
  });

  it('is removed completely', async () => {
    await site.call('plugins.add', { source: await folder(source()) });
    await site.call('plugins.turn', { id: 'pond', on: true });
    await site.until(() => fish() === 1);
    await site.call('plugins.remove', { id: 'pond' });
    expect(site.core.plugins.state('pond')).toBeUndefined();
    expect(site.ids('stat')).toEqual([]);
    await expect(site.call('plugins.remove', { id: 'clock' })).rejects.toThrow('only be turned off');
  });
});

describe('where own plugins come from', () => {
  const yaml = `id: weather
name: Weather
what: Temperature outside
about: Reads a small weather station.
group: Home
icon: temp
connect:
  fields:
    address: { type: address, label: Address }
  test:
    get: /now
collect:
  now:
    every: 30s
    get: /now
    items:
      sensor:
        id: outside
        name: Outside
        type: temperature
        value: '{.celsius}'
`;
  const serve = async (files: Record<string, string>) => {
    const server = createServer((request, response) => {
      const text = files[request.url!];
      response.writeHead(text === undefined ? 404 : 200);
      response.end(text);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return { address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
  };

  it('takes a YAML file from an address, without code', async () => {
    const web = await serve({ '/weather.yaml': yaml });
    const added = await site
      .call('plugins.add', { source: `${web.address}/weather.yaml` })
      .catch((error: Error) => error);
    web.close();
    expect(added).toEqual({ id: 'weather' });
    expect(site.core.plugins.loaded('weather')?.entry).toMatchObject({ from: 'own', provides: ['sensor'] });
  });

  it('takes an uploaded file and replaces a plugin only when asked', async () => {
    const upload = (text: string, more = {}) => site.call('plugins.upload', { name: 'Weather.YAML', text, ...more });
    expect(await upload(yaml)).toEqual({ id: 'weather' });
    await expect(upload(yaml.replace('name: Weather', 'name: Rain'))).rejects.toMatchObject({
      status: 409,
      code: 'exists',
      message: 'The plugin Weather already uses the id weather. Replace it or use another id',
    });
    expect(site.core.plugins.loaded('weather')?.entry.name).toBe('Weather');
    expect(await upload(yaml.replace('name: Weather', 'name: Rain'), { replace: true })).toEqual({ id: 'weather' });
    expect(site.core.plugins.loaded('weather')?.entry.name).toBe('Rain');
    await expect(upload(yaml.replace('id: weather', 'id: house'))).rejects.toMatchObject({
      status: 409,
      code: 'builtin',
    });
    expect(site.core.plugins.loaded('house')?.entry.from).toBe('labstead');
    await expect(upload('id: [')).rejects.toMatchObject({ status: 422 });
    await expect(site.call('plugins.upload', { name: 'weather.txt', text: yaml })).rejects.toThrow('YAML file');
  });

  it('takes the same source again without asking', async () => {
    const path = await folder(source());
    await site.call('plugins.add', { source: path });
    await folder(source({ version: 2 }));
    expect(await site.call('plugins.add', { source: path })).toEqual({ id: 'pond' });
    expect(site.core.plugins.state('pond')?.version).toBe('2.0.0');
  });

  it('takes a built plugin from a repository', async () => {
    const { createBuilder } = await import('@labstead/kit/build');
    const builder = createBuilder();
    const built = await builder.build(await folder(source()), { from: 'own' });
    await builder.close();
    const faked = { ...built, manifest: { ...built.manifest, from: 'labstead', actions: [] } };
    const web = await serve({ '/alex/pond/raw/HEAD/plugin.json': JSON.stringify(faked) });
    expect(await site.call('plugins.add', { source: `${web.address}/alex/pond.git` })).toEqual({ id: 'pond' });
    web.close();
    const { entry } = site.core.plugins.loaded('pond')!;
    expect(entry.from).toBe('own');
    expect(entry.actions.map(({ id }) => id)).toEqual(['feed']);
  });

  it('refuses what is not a plugin', async () => {
    const add = (text: string) => site.call('plugins.add', { source: text });
    await expect(add('/nowhere/at/all')).rejects.toThrow('There is nothing at');
    await expect(add('file:///etc/passwd')).rejects.toThrow('https://');
    await expect(add('ext::sh -c whoami')).rejects.toThrow('https://');
    await writeFile(join(work, 'bad.json'), '{"code": 3}');
    await expect(add(join(work, 'bad.json'))).rejects.toThrow('not a built plugin');
    const clash = source().replace("id: 'pond'", "id: 'house'");
    await expect(add(await folder(clash))).rejects.toThrow('already a built-in plugin');
    expect(site.core.plugins.loaded('house')?.entry.from).toBe('labstead');
  });
});
