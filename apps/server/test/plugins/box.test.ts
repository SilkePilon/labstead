import { afterAll, beforeAll, expect, it } from 'vitest';
import { createService, type Service } from './service.ts';
import { openSite, removeSite, type Site } from './site.ts';

let site: Site;
let service: Service;
beforeAll(async () => {
  [site, service] = await Promise.all([openSite(), createService()]);
  await site.call('plugins.turn', { id: 'clock', on: true });
  await site.call('connections.save', { plugin: 'house', fields: { address: service.address, key: 'right' } });
  await site.until(() => site.connection('house')?.state === 'connected' && site.ids('stat').length > 0);
});
afterAll(async () => {
  await site.stop();
  await service.close();
  removeSite(site);
});

it('connects plugins without an address by themselves', () => {
  expect(site.connection('clock')).toMatchObject({ state: 'connected', name: 'Clock' });
});

it('opens a shell that echoes, resizes and closes', async () => {
  await site.until(() => site.one('part', 'web-1'));
  const item = site.core.items.one('part', 'web-1')!;
  const source = site.core.plugins.able('part', 'web-1', 'terminal')!;
  const args = { item, cols: 80, rows: 24 } as never;
  const shell = await site.core.plugins.shell(source.connection, ['terminal', 'open'], args, {
    me: site.core.access.system('chat'),
  });
  const heard: string[] = [];
  const reading = (async () => {
    for await (const chunk of shell) heard.push(Buffer.from(chunk).toString());
  })().catch(() => {});
  await shell.send('ls');
  await shell.resize(100, 30);
  await site.until(() => heard.length === 3);
  expect(heard).toEqual(['80x24', 'echo ls', 'size 100x30']);
  shell.close();
  await reading;
});

it('gives requests from outside to the plugin, and nothing unsafe back', async () => {
  await site.call('connections.save', { plugin: 'chat', fields: { room: 'home' } });
  await site.until(() => site.connection('chat')?.state === 'connected');
  const inbox = site.connection('chat')!.inbox!;
  expect(inbox).toMatch(/^https:\/\/lab\.example\.com\/in\/[\w-]{43}$/);
  const token = inbox.split('/').pop()!;
  const request = { method: 'POST', path: '/hello', query: {}, headers: {}, text: 'hi' };
  const reply = await site.core.plugins.receive(token, request);
  expect(reply).toEqual({
    status: 200,
    json: { method: 'POST', path: '/hello', body: 'hi', room: 'home' },
    headers: { 'content-type': 'text/plain', 'x-room': 'home' },
  });
  await expect(site.core.plugins.receive(`${token}x`, request)).rejects.toMatchObject({ status: 404 });
  expect(site.core.plugins.providers('notifier')).toEqual([{ plugin: 'chat', connection: 'chat' }]);
});

it('limits what a connection can keep', async () => {
  const { createKeep } = await import('../../src/plugins/keep.ts');
  const keep = createKeep(site.core.db);
  keep.set('x', 'a', { b: 1 });
  expect(keep.get('x', 'a')).toEqual({ b: 1 });
  expect(() => keep.set('x', 'big', 'x'.repeat(1_100_000))).toThrow('1 MB');
  for (let index = 0; index < 499; index++) keep.set('x', `k${index}`, 1);
  expect(() => keep.set('x', 'more', 1)).toThrow('500 keys');
  keep.delete('x', 'a');
  expect(keep.get('x', 'a')).toBeUndefined();
});
