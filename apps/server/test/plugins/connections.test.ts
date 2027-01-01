import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createService, type Service } from './service.ts';
import { openSite, person, removeSite, type Site, whoIs } from './site.ts';

let site: Site;
let service: Service;
beforeEach(async () => {
  [site, service] = await Promise.all([openSite(), createService()]);
});
afterEach(async () => {
  await site.stop();
  await service.close();
  removeSite(site);
});
const connect = async (key = 'right') => {
  const saved = await site.call('connections.save', { plugin: 'house', fields: { address: service.address, key } });
  await site.until(() => site.connection(saved.id)?.state === 'connected' && site.ids('part').length > 0);
  return saved;
};

describe('before it is saved', () => {
  it('tries a key and never keeps a wrong one', async () => {
    const wrong = { plugin: 'house', fields: { address: service.address, key: 'wrong' } };
    const tried = await site.call('connections.test', wrong);
    expect(tried).toMatchObject({ ok: false });
    expect(tried.fault).toMatch(/key/i);
    await expect(site.call('connections.save', wrong)).rejects.toMatchObject({ code: 'login' });
    expect(site.core.plugins.connections()).toEqual([]);
    expect(site.core.db.all('SELECT * FROM plugins_connections')).toEqual([]);
  });

  it('says what is missing, unknown or forbidden', async () => {
    const save = (fields: Record<string, string>) => site.call('connections.save', { plugin: 'house', fields });
    await expect(save({ address: service.address })).rejects.toThrow('API key is missing');
    await expect(save({ color: 'red' })).rejects.toThrow('has no field color');
    await expect(save({ address: 'http://169.254.169.254/latest', key: 'x' })).rejects.toThrow('not allowed');
    const tried = await site.call('connections.test', { plugin: 'house', fields: { address: service.address } });
    expect(tried).toEqual({ ok: false, fault: 'API key is missing' });
  });

  it('gives no raw answer of an address back', async () => {
    service.house.answers.set('/info', { status: 500, private: 'inner secret' });
    const fields = { address: service.address, key: 'right' };
    const tried = await site.call('connections.test', { plugin: 'house', fields });
    expect(tried.ok).toBe(false);
    expect(JSON.stringify(tried)).not.toContain('inner secret');
  });
});

describe('secrets', () => {
  it('seals them, hides them and keeps them out of the box', async () => {
    const saved = await connect();
    expect(JSON.stringify(saved)).not.toContain('right');
    const row = site.core.db.get<{ secrets: string; fields: string }>('SELECT * FROM plugins_connections')!;
    expect(row.secrets).toMatch(/^sealed:/);
    expect(row.fields).not.toContain('right');
    const task = await site.call('actions.run', { action: 'house.peek', input: {} });
    const { result } = await site.core.tasks.wait(task.id);
    expect(JSON.stringify(result)).not.toContain('right');
    expect(service.asked.every(({ key }) => key === 'right')).toBe(true);
  });

  it('asks for the key again when the address changes', async () => {
    await connect();
    const other = await createService();
    const move = { id: 'house', plugin: 'house', fields: { address: other.address } };
    expect(await site.call('connections.test', move)).toEqual({ ok: false, fault: 'API key is missing' });
    expect(other.asked).toEqual([]);
    await site.call('connections.save', { ...move, fields: { address: other.address, key: 'right' } });
    await site.until(() => other.count('/apps') > 0);
    await other.close();
  });

  it('keeps the key when only the name changes', async () => {
    await connect();
    const saved = await site.call('connections.save', { id: 'house', plugin: 'house', name: 'Main', fields: {} });
    expect(saved).toMatchObject({ name: 'Main', filled: ['key'] });
  });

  it('shows addresses only to people who manage plugins', async () => {
    await connect();
    const shapes: ((who: unknown, entry: unknown) => unknown)[] = [];
    site.core.live.shape = ((_topic: string, view: never) => shapes.push(view)) as never;
    const { createPlugins } = await import('../../src/plugins/index.ts');
    const second = Object.create(site.core) as typeof site.core;
    second.db = Object.assign(Object.create(site.core.db), { migrate() {} });
    createPlugins(second, { folder: '/nowhere', live: true });
    const connection = site.connection('house')!;
    expect(shapes[0]!(whoIs(person('Sam', 'block')), connection)).toMatchObject({ fields: {}, filled: [] });
    expect(shapes[0]!(whoIs(person('Alex')), connection)).toEqual(connection);
  });
});

describe('state', () => {
  it('stays connected when one part cannot be read, and says so', async () => {
    await connect();
    service.house.answers.set('/parts', { status: 403 });
    site.core.plugins.refresh('house', { collector: 'parts' });
    await site.until(() => service.count('/parts') === 2);
    await site.until(() => {
      site.core.plugins.refresh('house', { collector: 'parts' });
      return site.connection('house')?.fault;
    });
    expect(site.connection('house')).toMatchObject({ state: 'connected' });
    expect(site.ids('part')).toEqual(['web-1']);
  });

  it('removes everything with the connection', async () => {
    await connect();
    await site.call('connections.remove', { id: 'house' });
    expect(site.core.plugins.connections()).toEqual([]);
    expect(site.ids('app')).toEqual([]);
  });

  it('comes back after a restart with the same ids', async () => {
    await connect();
    site.core.items.rename('app', 'web', { name: 'Front' });
    await site.stop();
    site = await openSite({ data: site.data });
    expect(site.connection('house')).toMatchObject({ plugin: 'house', filled: ['key'] });
    await site.until(() => site.ids('app').length === 2);
    expect(site.one('app', 'web')?.name).toBe('Front');
  });

  it('opens a connection by itself only when none is given', async () => {
    await site.call('connections.save', { plugin: 'radio', fields: { address: 'http://192.0.2.7' } });
    expect(site.core.plugins.connections().map(({ fields }) => fields)).toEqual([{ address: 'http://192.0.2.7' }]);
    await site.call('connections.remove', { id: 'radio' });
    await site.call('plugins.turn', { id: 'radio', on: false });
    await site.call('plugins.turn', { id: 'radio', on: true });
    expect(site.core.plugins.connections()).toMatchObject([{ id: 'radio', fields: {} }]);
  });

  it('finds the app behind the address of a connection', async () => {
    service.house.apps[0]!.addresses = ['10.0.0.5:9000'];
    await connect();
    await site.call('connections.save', { plugin: 'chat', fields: { room: 'home', address: 'http://10.0.0.5:9000' } });
    expect(site.connection('chat')?.app).toBe('web');
  });

  it('uses the settings of the plugin', async () => {
    await connect();
    await site.call('plugins.settings', { id: 'house', settings: { prefix: 'My ' } });
    await site.until(() => site.one('app', 'web')?.name === 'My Web');
    await expect(site.call('plugins.settings', { id: 'house', settings: { loud: 'maybe' } })).rejects.toThrow('Loud');
  });
});
