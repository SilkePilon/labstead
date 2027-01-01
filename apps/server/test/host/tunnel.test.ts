import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { WebSocketServer } from 'ws';
import type { Link, Way } from '../../src/host/index.ts';
import { readService } from '../../src/host/net/inside.ts';
import { fakeCluster } from './fake-cluster.ts';
import { later, MemoryTrust, serve, serveTcp, Typing, take, text, useHost } from './setup.ts';

const app = async (name: string) => {
  const one = await serve((request, response) => {
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ name, host: request.headers.host }));
  });
  return one.port;
};
const from = (address: string, ways: Way[], link: Partial<Link> = {}, more: object = {}) =>
  useHost({ link: { address, typed: true, ...link }, ways: () => ways, ...more });

test('reads the names of services', () => {
  expect(readService('web.tools')).toEqual({ service: 'web', namespace: 'tools', sure: false });
  expect(readService('web.tools.svc')).toEqual({ service: 'web', namespace: 'tools', sure: true });
  expect(readService('web.tools.svc.cluster.local')).toMatchObject({ service: 'web', sure: true });
  expect(readService('web.tools.svc.lab.example')).toMatchObject({ service: 'web', sure: false });
  expect(readService('db-0.db.data.svc')).toMatchObject({ pod: 'db-0', service: 'db', namespace: 'data' });
  for (const other of ['web', 'a.b.c', '10.43.0.1', 'svc.cluster.local.example.com', 'a.b.c.d.svc'])
    expect(readService(other)).toBeUndefined();
});

test('reaches a service through the cluster, and uses a connection again', async () => {
  const { way, seen } = await fakeCluster({ 'tools/web': { port: 80, pods: { 'web-1': await app('web') } } });
  const { get } = from('http://web.tools.svc', [way()]);
  for (let round = 0; round < 5; round++) expect(await get('/')).toEqual({ name: 'web', host: 'web.tools.svc' });
  expect(seen.forwards).toEqual(['web-1']);
});

test('spreads over pods and never opens more than 32 to one', async () => {
  const pods = { 'web-1': await app('one'), 'web-2': await app('two') };
  const { way } = await fakeCluster({ 'tools/web': { port: 80, pods } });
  const hosts = Array.from({ length: 10 }, (_, n) => from('http://web.tools.svc', [way()], { id: `app-${n}` }));
  const all = await Promise.all(Array.from({ length: 200 }, (_, n) => hosts[n % 10]!.get('/')));
  expect(new Set(all.map(({ name }) => name))).toEqual(new Set(['one', 'two']));

  const silent = await serveTcp(() => {});
  const other = await fakeCluster({ 'tools/queue': { port: 9, pods: { 'queue-1': silent.port } } });
  const { call } = from('queue.tools.svc:9', [other.way()]);
  const open = () => call('tcp', ['queue.tools.svc:9', { timeout: '1s' }, new Typing()]);
  const tried = await Promise.allSettled(Array.from({ length: 40 }, open));
  expect(tried.filter(({ status }) => status === 'fulfilled')).toHaveLength(32);
  expect(other.seen.most).toBe(32);
});

test('follows when the pod is replaced', async () => {
  const cluster = await fakeCluster({ 'tools/web': { port: 80, pods: { 'web-1': await app('old') } } });
  const { get } = from('http://web.tools.svc', [cluster.way()]);
  expect((await get('/')).name).toBe('old');
  const fresh = await app('new');
  cluster.state.services['tools/web']!.pods = {};
  for (const socket of cluster.sockets.clients) socket.terminate();
  setTimeout(() => {
    cluster.state.services['tools/web']!.pods = { 'web-2': fresh };
  }, 700);
  await expect.poll(async () => (await get('/')).name, { timeout: 8000 }).toBe('new');
}, 10_000);

test('carries WebSockets, MQTT and encrypted connections', async () => {
  const sockets = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  later(() => sockets.close());
  sockets.on('connection', (socket) => socket.on('message', (data) => socket.send(`echo ${data}`)));
  await new Promise<void>((ready) => sockets.once('listening', () => ready()));
  const folder = mkdtempSync(join(tmpdir(), 'labstead-tunnel-'));
  later(() => rmSync(folder, { recursive: true }));
  const pem = (name: string) => join(folder, name);
  const made = [
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '2',
    '-subj',
    '/CN=web',
    '-keyout',
    pem('key'),
    '-out',
    pem('cert'),
  ];
  execFileSync('openssl', ['req', '-x509', ...made], { stdio: 'ignore' });
  const names: unknown[] = [];
  const secure = await serve((_, response) => response.end('{"safe":true}'), {
    key: readFileSync(pem('key'), 'utf8'),
    cert: readFileSync(pem('cert'), 'utf8'),
  });
  secure.server.on('secureConnection', ({ servername }) => names.push(servername));
  const broker = await serveTcp((socket) => {
    let waiting = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      waiting = Buffer.concat([waiting, chunk]);
      while (waiting.length > 1 && waiting.length >= waiting[1]! + 2) {
        const packet = waiting.subarray(0, waiting[1]! + 2);
        waiting = waiting.subarray(packet.length);
        if (packet[0] === 0x10) socket.write(Buffer.from([0x20, 2, 0, 0]));
        if (packet[0] !== 0x32) continue;
        const at = 4 + packet.readUInt16BE(2);
        socket.write(Buffer.from([0x40, 2, packet[at]!, packet[at + 1]!]));
      }
    });
  });
  const { way } = await fakeCluster({
    'tools/live': { port: 80, pods: { live: (sockets.address() as { port: number }).port } },
    'tools/safe': { port: 443, pods: { safe: secure.port } },
    'home/mqtt': { port: 1883, pods: { mqtt: broker.port } },
  });

  const typing = new Typing();
  const live = await from('http://live.tools.svc', [way()]).call('http.socket', ['/', {}, typing]);
  typing.type('hello');
  expect(await take(live, 1)).toEqual(['echo hello']);

  const trust = new MemoryTrust();
  expect(await from('https://safe.tools.svc', [way()], {}, { trust }).get('/')).toEqual({ safe: true });
  expect(names).toEqual(['safe.tools.svc']);
  expect([...trust.seen.keys()]).toEqual(['one safe.tools.svc:443']);

  const { call } = from('mqtt://mqtt.home.svc', [way()], { via: 'mqtt', fields: { version: '3.1.1' } });
  await call('mqtt.publish', ['lamp', 'on', {}]);
}, 15_000);

test('says in one sentence what to do when it may not forward', async () => {
  const closed = await fakeCluster({ 'tools/web': { port: 80, pods: { 'web-1': 1 } } }, { allowed: false });
  const address = 'http://web.tools.svc.cluster.local';
  await expect(from(address, [closed.way()]).get('/')).rejects.toMatchObject({
    code: 'name',
    message: expect.stringMatching(/only works inside the cluster: allow port-forward/),
  });
  await expect(from(address, []).get('/')).rejects.toMatchObject({
    code: 'name',
    message: expect.stringMatching(/only works inside a cluster: connect that cluster/),
  });
}, 30_000);

test('a plugin gets no more than the address that was typed', async () => {
  const { way, seen } = await fakeCluster({
    'tools/web': { port: 80, pods: { 'web-1': await app('web') } },
    'tools/vault': { port: 80, pods: { 'vault-1': await app('vault') } },
  });
  const typed = from('http://web.tools.svc', [way()], {}, { reach: ['local', 'vault.tools.svc.cluster.local', '*'] });
  await expect(typed.get('http://vault.tools.svc.cluster.local/')).rejects.toMatchObject({ code: 'name' });
  await expect(typed.get('http://vault.tools.svc/')).rejects.toThrow();
  const strict = from('http://web.tools.svc', [way()]);
  await expect(strict.get('http://vault.tools.svc/')).rejects.toMatchObject({ code: 'blocked' });
  await expect(strict.get('http://web.tools.svc:81/')).rejects.toMatchObject({ code: 'blocked' });
  const author = from('http://vault.tools.svc', [way()], { typed: false });
  await expect(author.get('/')).rejects.toMatchObject({ code: 'name' });
  const field = from('http://web.tools.svc', [way()], {}, { reach: ['{other}'], fields: { other: 'vault.tools.svc' } });
  expect(seen.forwards).toEqual([]);
  expect((await field.get('http://vault.tools.svc/')).name).toBe('vault');
}, 30_000);

test('never guesses between two clusters', async () => {
  const one = await fakeCluster({ 'tools/web': { port: 80, pods: { a: await app('one') } } }, { name: 'One' });
  const two = await fakeCluster({ 'tools/web': { port: 80, pods: { b: await app('two') } } }, { name: 'Two' });
  await expect(from('http://web.tools.svc', [one.way(), two.way()]).get('/')).rejects.toMatchObject({
    code: 'input',
    message: 'web.tools.svc exists in One and in Two. Connect it from the page of its app',
  });
  expect(await from('http://web.tools.svc', [one.way(), two.way({ home: true })]).get('/')).toMatchObject({
    name: 'two',
  });
});

test('ends every tunnel when the cluster is disconnected', async () => {
  const silent = await serveTcp((socket) => socket.write('hi'));
  const { way } = await fakeCluster({ 'tools/queue': { port: 9, pods: { queue: silent.port } } });
  const { call, host } = from('queue.tools.svc:9', [way()]);
  const stream = (await call('tcp', ['queue.tools.svc:9', {}, new Typing()])) as AsyncIterable<Uint8Array>;
  const reading = stream[Symbol.asyncIterator]();
  expect(text([(await reading.next()).value])).toBe('hi');
  host.closeLink('Rack');
  await expect(reading.next()).rejects.toThrow('Rack is not connected');
});

test('refused ports and missing services are named', async () => {
  const { way } = await fakeCluster({ 'tools/web': { port: 80, pods: { 'web-1': 1 } } });
  await expect(from('http://web.tools.svc', [way()]).get('/')).rejects.toMatchObject({ code: 'refused' });
  await expect(from('http://web.tools.svc:81', [way()]).get('/')).rejects.toThrow('the service has no port 81');
  await expect(from('http://gone.tools.svc', [way()]).get('/')).rejects.toThrow(
    'There is no service gone.tools.svc in Rack',
  );
}, 30_000);
