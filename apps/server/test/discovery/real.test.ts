import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { Board, Discovery } from '@labstead/protocol';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createChecks } from '../../src/checks/index.ts';
import { createDiscovery } from '../../src/discovery/index.ts';
import { createItems } from '../../src/items/index.ts';
import { createPlugins } from '../../src/plugins/index.ts';
import { createTasks } from '../../src/tasks/index.ts';
import { Stream, startTest, type TestServer, type Visitor } from '../kit/server.ts';
import { around } from './home.ts';

const folder = join(import.meta.dirname, 'plugins');
const servers: Server[] = [];
let site: TestServer;
let owner: Visitor;
let stream: Stream;

const serve = async (product: string) => {
  const server = createServer((request, response) => {
    if (request.url === '/info') return void response.end(`{"product":"${product}"}`);
    if (request.headers['x-key'] !== 'right-key') return void response.writeHead(401).end();
    response.setHeader('content-type', 'application/json');
    response.end('42');
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return (server.address() as AddressInfo).port;
};
const discovery = (fits: (doc: Discovery) => boolean): Promise<Discovery> =>
  stream
    .until((message) => message.topic === 'discovery' && message.doc && fits(message.doc), 15_000)
    .then(({ doc }) => doc);

beforeAll(async () => {
  const ports = { films: await serve('films'), shield: await serve('shield') };
  site = await startTest(
    {},
    {
      parts: {
        items: (core) => createItems(core),
        plugins: (core) => createPlugins(core, { folder, live: true }),
        tasks: createTasks,
        checks: (core) => createChecks(core),
      },
      modules: [
        (core) =>
          createDiscovery(core, {
            around: around({ container: false, nets: [{ address: '127.0.0.1', cidr: '', mac: '' }] }),
          }),
      ],
    },
  );
  owner = await site.owner();
  stream = await Stream.open(owner, ['discovery', 'boards', 'connections']);
  await owner.call('plugins.settings', { id: 'box', settings: ports });
  await owner.call('plugins.turn', { id: 'box', on: true });
}, 30_000);
afterAll(async () => {
  stream?.stop();
  await site?.clean();
  for (const server of servers) server.close();
});

it('finds running apps, connects what needs no key and asks for the rest', async () => {
  const { found } = await discovery(
    ({ found }) => found.length === 2 && found.some(({ state }) => state === 'connected'),
  );
  expect(found).toEqual([
    expect.objectContaining({
      plugin: 'films',
      app: 'films',
      needs: ['token'],
      unlock: true,
      state: 'new',
      fresh: false,
    }),
    expect.objectContaining({ plugin: 'shield', app: 'shield', needs: [], state: 'connected' }),
  ]);
  expect(found[0]!.address).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
});
it('connects an app once, also when its plugin is turned on in the same moment', async () => {
  await owner.call('plugins.turn', { id: 'shield', on: false });
  await owner.call('plugins.turn', { id: 'shield', on: true });
  await owner.call('discovery.scan', { network: false });
  await new Promise((done) => setTimeout(done, 800));
  const made = stream.messages.flatMap((message) => {
    const { topic, set = [] } = message as { topic?: string; set?: { id: string; plugin: string }[] };
    return topic === 'connections' ? set.filter(({ plugin }) => plugin === 'shield').map(({ id }) => id) : [];
  });
  expect([...new Set(made)]).toHaveLength(1);
});
it('reads the key from the app after a yes and connects it', async () => {
  const made = await owner.call('connections.unlock', { found: 'films@films' });
  expect(made).toMatchObject({ plugin: 'films', app: 'films', filled: ['token'] });
  expect(made.fields).not.toHaveProperty('token');
  await discovery(({ found }) => found.length === 2 && found.every(({ state }) => state === 'connected'));
});
it('previews and applies what the labels say', async () => {
  const { imports } = await discovery(({ imports }) => imports.find(({ id }) => id === 'labels')?.ready === true);
  expect(imports[0]).toMatchObject({ id: 'labels', ready: true, done: null });
  const preview = await owner.call('imports.preview', { id: 'labels' });
  expect(preview.apps).toEqual([{ name: 'Cinema', app: 'films', address: 'https://films.home.example' }]);
  const result = await owner.call('imports.apply', { id: 'labels' });
  expect(result.done).toContain('1 name');
  expect((await owner.call('imports.preview', { id: 'labels' })).apps.map(({ address }) => address)).not.toContain(
    undefined,
  );
});
it('fills Home and keeps the secret out of everything the site hears', async () => {
  const shown = (message: { topic: string; set?: Board[] }) =>
    message.topic === 'boards' &&
    (message.set ?? []).some(({ id, widgets }) => id === 'home' && widgets.some(({ kind }) => kind === 'apps'));
  await stream.until(shown, 5000);
  await owner.call('setup.finish', { pages: null });
  const boot = await owner.boot();
  expect(boot.boards[0]).toMatchObject({ id: 'home', auto: true });
  expect(boot.boards[0].widgets.some(({ kind }: { kind: string }) => kind === 'apps')).toBe(true);
  expect(JSON.stringify(stream.messages)).not.toContain('right-key');
});
it('only hints at an app that appears after the setup, and stays quiet when asked', async () => {
  await owner.call('plugins.settings', {
    id: 'box',
    settings: { late: await serve('films'), open: await serve('shield') },
  });
  const lateOf = ({ found }: Discovery) => found.find(({ id }) => id === 'films@late');
  const openOf = ({ found }: Discovery) => found.find(({ id }) => id === 'shield@open');
  const doc = await discovery((now) => lateOf(now) !== undefined && openOf(now)?.opens !== undefined);
  expect(lateOf(doc)).toMatchObject({ fresh: true, state: 'new' });
  expect(openOf(doc)).toMatchObject({ fresh: true, state: 'new', needs: [], opens: true });
  expect(doc.found.at(-1)).toMatchObject({ name: 'Films in store', app: 'store', helper: 'store', fresh: false });
  expect(doc.found.filter(({ helper }) => helper)).toHaveLength(1);
  await owner.call('discovery.ignore', { id: 'films@late', ignored: true });
  expect(lateOf(await discovery((doc) => lateOf(doc)?.state === 'ignored'))).toMatchObject({ fresh: false });
});
