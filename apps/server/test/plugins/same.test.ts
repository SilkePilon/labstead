import { afterEach, beforeEach, expect, it } from 'vitest';
import { createService, type Service } from './service.ts';
import { openSite, removeSite, type Site } from './site.ts';

let site: Site;
let first: Service;
let second: Service;
beforeEach(async () => {
  [site, first, second] = await Promise.all([openSite(), createService(), createService()]);
  first.house.same = 'engine-1';
  second.house.same = 'engine-1';
});
afterEach(async () => {
  await site.stop();
  await Promise.all([first.close(), second.close()]);
  removeSite(site);
});
const fields = ({ address }: Service) => ({ address, key: 'right' });
const save = (service: Service, id?: string) =>
  site.call('connections.save', { plugin: 'house', fields: fields(service), ...(id ? { id } : {}) });
const text = 'Already connected as House on House one';

it('refuses the same service a second time, whoever asks', async () => {
  await save(first);
  expect(await site.call('connections.test', { plugin: 'house', fields: fields(second) })).toEqual({
    ...{ ok: false, fault: text, same: 'house' },
  });
  await expect(save(second)).rejects.toMatchObject({ status: 409, code: 'same', message: text });
  const found = { plugin: 'house', fields: fields(second), from: 'found' as const };
  await expect(site.core.plugins.connect(found)).rejects.toThrow(text);
  expect(site.core.plugins.connections()).toHaveLength(1);
});

it('lets a connection move to another address of the same service', async () => {
  await save(first);
  expect(await save(second, 'house')).toMatchObject({ id: 'house', fields: { address: second.address } });
});

it('allows two services, also when they do not say who they are', async () => {
  second.house.same = 'engine-2';
  await save(first);
  await save(second);
  const third = await createService();
  await save(third);
  expect(site.core.plugins.connections()).toHaveLength(3);
  await third.close();
});

it('keeps the oldest when two turn out to be the same later, also after a restart', async () => {
  second.house.same = undefined;
  await save(first);
  await save(second);
  await site.until(() => site.connection('house-2')?.state === 'connected' && site.ids('app').length === 4);
  second.house.same = 'engine-1';
  await site.stop();
  site = await openSite({ data: site.data });
  await site.until(() => site.connection('house-2')?.state === 'failed');
  expect(site.connection('house-2')?.fault).toBe(text);
  await site.until(() => site.connection('house')?.state === 'connected' && site.ids('app').length === 2);
});
