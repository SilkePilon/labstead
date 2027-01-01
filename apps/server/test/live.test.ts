import { request } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { itemOf } from './kit/parts.ts';
import { Stream, startTest, type TestServer, type Visitor } from './kit/server.ts';

const ids = (message: { set?: { id: string }[] }) => (message.set ?? []).map((entry) => entry.id);

describe('live updates', () => {
  let server: TestServer;
  let owner: Visitor;
  beforeAll(async () => {
    server = await startTest();
    owner = await server.owner();
    server.items.put(itemOf('app', 'jellyfin'), itemOf('app', 'vault'), itemOf('machine', 'mini'));
  });
  afterAll(() => server.clean());

  it('has headers that proxies leave alone', async () => {
    const stream = await Stream.open(owner);
    const { headers } = (stream as unknown as { response: Response }).response;
    expect(headers.get('content-type')).toContain('text/event-stream');
    expect(headers.get('cache-control')).toBe('no-cache, no-transform');
    expect(headers.get('x-accel-buffering')).toBe('no');
    expect(headers.get('content-encoding')).toBe('identity');
    stream.stop();
  });
  it('sends the whole list first and then only changes', async () => {
    const stream = await Stream.open(owner);
    await owner.post(`/api/live/${stream.client}`, { add: ['items:app', 'settings', 'me'] });
    expect(ids(await stream.until((message) => message.topic === 'items:app' && message.reset))).toEqual([
      'jellyfin',
      'vault',
    ]);
    expect(await stream.until((message) => message.topic === 'settings')).toMatchObject({ doc: { name: 'Home' } });
    server.items.put(itemOf('app', 'vault', { name: 'Vault' }));
    expect(await stream.until((message) => message.topic === 'items:app' && !message.reset)).toMatchObject({
      set: [{ id: 'vault', name: 'Vault' }],
    });
    server.core.live.put('items:app', [], ['vault', 'never-seen']);
    expect(await stream.until((message) => message.gone)).toMatchObject({ gone: ['vault'] });
    await owner.post(`/api/live/${stream.client}`, { drop: ['items:app'] });
    const before = stream.messages.length;
    server.items.put(itemOf('app', 'jellyfin', { name: 'Again' }));
    await owner.call('settings.save', { name: 'Lab' });
    await stream.until((message) => message.topic === 'settings' && message.doc.name === 'Lab');
    expect(stream.messages.slice(before).some((message) => message.topic === 'items:app')).toBe(false);
    stream.stop();
  });
  it('merges a burst into a few messages', async () => {
    const stream = await Stream.open(owner, ['items:app']);
    await stream.until((message) => message.reset);
    for (let at = 1; at <= 200; at++) {
      server.items.put(itemOf('app', 'jellyfin', { name: `v${at}` }));
      if (at % 20 === 0) await new Promise((done) => setTimeout(done, 10));
    }
    await stream.until((message) => message.set?.[0]?.name === 'v200');
    expect(
      stream.messages.filter((message) => message.topic === 'items:app' && !('reset' in message)).length,
    ).toBeLessThanOrEqual(3);
    stream.stop();
  });
  it('sends nobody what they may not see', async () => {
    const guest = await server.join(owner, 'Sam', 'guest', ['jellyfin']);
    const stream = await Stream.open(guest, ['items:app', 'items:machine', 'connections', 'issues']);
    await stream.until((message) => message.topic === 'items:machine');
    server.items.put(itemOf('app', 'vault', { name: 'Hidden vault' }), itemOf('app', 'jellyfin', { name: 'Seen' }));
    await stream.until((message) => message.set?.some((entry: { name: string }) => entry.name === 'Seen'));
    expect(JSON.stringify(stream.messages)).not.toMatch(/vault|mini/);
    await owner.call('access.save', { id: guest.id, apps: ['vault'] });
    const reset = await stream.until(
      (message) => message.topic === 'items:app' && message.reset && ids(message).includes('vault'),
    );
    expect(ids(reset)).toEqual(['vault']);
    await owner.call('access.save', { id: guest.id, apps: null });
    await stream.until((message) => message.topic === 'items:machine' && ids(message).includes('mini'));
    stream.stop();
  });
  it('belongs to the one who opened it', async () => {
    const stream = await Stream.open(owner);
    const guest = await server.join(owner, 'Kim', 'admin');
    expect((await guest.post(`/api/live/${stream.client}`, { add: ['settings'] })).status).toBe(404);
    expect((await server.visitor().fetch('/api/live')).status).toBe(401);
    stream.stop();
  });
  it('forgets a client that left, and holds nothing back for a slow one', async () => {
    const calm = Date.now() + 3000;
    while (server.core.live.size() && Date.now() < calm) await new Promise((done) => setTimeout(done, 20));
    const count = server.core.live.size();
    const cookie = [...owner.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    const slow = request(
      `http://127.0.0.1:${server.port}/api/live?topics=items:app`,
      { headers: { cookie, host: `localhost:${server.port}` } },
      (answer) => answer.pause(),
    );
    slow.on('error', () => {});
    slow.end();
    const late = Date.now() + 3000;
    while (server.core.live.size() === count && Date.now() < late) await new Promise((done) => setTimeout(done, 20));
    expect(server.core.live.size()).toBe(count + 1);
    const before = process.memoryUsage().heapUsed;
    const wide = 'x'.repeat(20_000);
    for (let at = 0; at < 300; at++) {
      server.items.put(itemOf('app', 'jellyfin', { name: `${at}${wide}` }));
      if (at % 30 === 0) await new Promise((done) => setTimeout(done, 60));
    }
    global.gc?.();
    expect(process.memoryUsage().heapUsed - before).toBeLessThan(40_000_000);
    slow.destroy();
    while (server.core.live.size() > count && Date.now() < late + 3000)
      await new Promise((done) => setTimeout(done, 20));
    expect(server.core.live.size()).toBe(count);
  });
});
