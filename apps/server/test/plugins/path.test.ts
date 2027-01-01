import { afterEach, beforeEach, expect, it } from 'vitest';
import { createService, type Service } from './service.ts';
import { openSite, removeSite, type Site } from './site.ts';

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

it('goes from a click on "on" to items in the live stream, and runs an action', async () => {
  expect(site.core.plugins.catalog().map(({ id }) => id)).toEqual(['chat', 'clock', 'house', 'radio', 'wing']);
  await site.call('plugins.turn', { id: 'house', on: true });
  const fields = { address: service.address, key: 'right' };
  expect(await site.call('connections.test', { plugin: 'house', fields })).toEqual({ ok: true, version: '1.2' });
  const saved = await site.call('connections.save', { plugin: 'house', fields });
  expect(saved).toMatchObject({ id: 'house', filled: ['key'], fields: { address: service.address } });
  await site.until(() => site.connection('house')?.state === 'connected');
  await site.until(() => site.ids('part').length === 1);
  expect(site.ids('app')).toEqual(['db', 'web']);
  expect(site.one('part', 'web-1')).toMatchObject({ app: 'web', machine: 'mini' });
  site.core.items.flush();
  const sent = site.core.puts.filter(({ topic }) => topic === 'items:app').flatMap(({ entries }) => entries);
  expect(sent.map(({ id }) => id).sort()).toEqual(['db', 'web']);

  const task = await site.call('actions.run', { action: 'restart', kind: 'app', id: 'web', input: {} });
  service.house.apps[0]!.state = 'starting';
  const ended = await site.core.tasks.wait(task.id);
  expect(ended).toMatchObject({ state: 'done', result: { restarted: 'web' }, action: 'house.restart' });
  expect(ended.steps.map(({ text, state }) => [text, state])).toEqual([
    ['Stopping web', 'done'],
    ['Starting web', 'done'],
  ]);
  expect(ended.log).toMatchObject({ lines: 2 });
  expect(await site.call('tasks.log', { id: ended.log!.id, after: 0, limit: 100 })).toMatchObject({
    total: 2,
    lines: [{ at: 1, text: 'web started', part: 'Starting web' }, { text: 'token=[hidden]' }],
  });
  await site.until(() => site.one('app', 'web')?.state === 'starting', 2000);
});
