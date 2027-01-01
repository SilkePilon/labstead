import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import type { Connection, Discovery } from '@labstead/protocol';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createChecks } from '../../src/checks/index.ts';
import { createDiscovery } from '../../src/discovery/index.ts';
import { createItems } from '../../src/items/index.ts';
import { createPlugins } from '../../src/plugins/index.ts';
import { createTasks } from '../../src/tasks/index.ts';
import { Stream, startTest, type TestServer, type Visitor } from '../kit/server.ts';
import { around } from './home.ts';

const ports = { meter: 28471, vault: 28472, ghost: 28473 };
const servers: Server[] = [];
let site: TestServer;
let owner: Visitor;
let stream: Stream;

const serve = async (name: keyof typeof ports) => {
  const server = createServer((_, response) => void response.end(name));
  servers.push(server);
  await new Promise<void>((done) => server.listen(ports[name], '127.0.0.1', done));
};
const discovery = (fits: (doc: Discovery) => boolean): Promise<Discovery> =>
  stream
    .until((message) => message.topic === 'discovery' && message.doc && fits(message.doc), 10_000)
    .then(({ doc }) => doc);
const linksOf = (plugin: string): Connection[] => {
  const all = new Map<string, Connection>();
  for (const message of stream.messages) {
    const { topic, set = [], gone = [] } = message as { topic?: string; set?: Connection[]; gone?: string[] };
    if (topic !== 'connections') continue;
    for (const one of set) all.set(one.id, one);
    for (const id of gone) all.delete(id);
  }
  return [...all.values()].filter((one) => one.plugin === plugin);
};
const connected = (plugin: string) =>
  vi.waitFor(() => expect(linksOf(plugin)).toEqual([expect.objectContaining({ state: 'connected' })]), 10_000);

beforeAll(async () => {
  await serve('meter');
  await serve('vault');
  site = await startTest(
    {},
    {
      parts: {
        items: (core) => createItems(core),
        plugins: (core) => createPlugins(core, { folder: join(import.meta.dirname, 'alone'), live: true }),
        tasks: createTasks,
        checks: (core) => createChecks(core),
      },
      modules: [
        (core) =>
          createDiscovery(core, {
            around: around({ container: false, nets: [] }),
            names: { find: async () => [], reverse: async () => [], hear: async () => new Map() },
          }),
      ],
    },
  );
  owner = await site.owner();
  stream = await Stream.open(owner, ['discovery', 'connections']);
}, 30_000);
afterAll(async () => {
  stream?.stop();
  await site?.clean();
  for (const server of servers) server.close();
});

it('connects an app that needs no key as soon as its plugin is on', async () => {
  await owner.call('plugins.turn', { id: 'meter', on: true });
  await connected('meter');
  expect(linksOf('meter')).toEqual([
    expect.objectContaining({ from: 'found', fields: { address: `http://127.0.0.1:${ports.meter}` } }),
  ]);
});
it('fills in the address of an app that needs a key', async () => {
  await owner.call('plugins.turn', { id: 'vault', on: true });
  const { found } = await discovery((doc) => doc.found.some(({ plugin }) => plugin === 'vault'));
  expect(found.find(({ plugin }) => plugin === 'vault')).toMatchObject({
    ...{ address: `http://127.0.0.1:${ports.vault}`, needs: ['key'], state: 'new', fresh: false },
  });
  expect(linksOf('vault')).toEqual([]);
});
it('says nothing about an app that is not there', async () => {
  await owner.call('plugins.turn', { id: 'ghost', on: true });
  await owner.call('discovery.seek', { plugins: ['ghost'], network: true });
  expect(linksOf('ghost')).toEqual([]);
  expect(JSON.stringify(stream.messages.filter(({ topic }) => topic === 'discovery'))).not.toContain('ghost');
});
it('leaves an app alone that was disconnected, until its plugin is turned on again', async () => {
  const [{ id }] = linksOf('meter') as [Connection];
  await owner.call('connections.remove', { id });
  await vi.waitFor(() => expect(linksOf('meter')).toEqual([]), 5000);
  await owner.call('discovery.seek', { plugins: ['meter'], network: true });
  await new Promise((done) => setTimeout(done, 500));
  expect(linksOf('meter')).toEqual([]);
  await owner.call('plugins.turn', { id: 'meter', on: false });
  await owner.call('plugins.turn', { id: 'meter', on: true });
  await connected('meter');
  expect(linksOf('meter')).toHaveLength(1);
});
