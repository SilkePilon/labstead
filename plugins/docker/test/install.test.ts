import type { AppPlan } from '@labstead/sdk';
import { describe, expect, test } from 'vitest';
import { Ports } from '../src/install/around.ts';
import { ownedFolders } from '../src/install/folders.ts';
import { writeCompose } from '../src/install/plan.ts';

const around = { view: { units: [] } as never, ports: new Ports(new Map()), data: '/srv/appdata', proxy: 'proxy' };
const service = (more: Partial<AppPlan['services'][number]>): AppPlan => ({
  id: 'shop',
  name: 'Shop',
  services: [{ name: 'shop', image: 'ghcr.io/example/shop:1.2.3', ...more }],
});
const written = (more: Partial<AppPlan['services'][number]>) =>
  (writeCompose(service(more), around).value.services as Record<string, Record<string, unknown>>).shop!;

describe('the Compose file of a new app', () => {
  test('opens no port that is only for the other services', () => {
    expect(written({ ports: [{ inside: 5432, inner: true }] }).ports).toBeUndefined();
    expect(
      written({
        ports: [
          { inside: 5432, inner: true },
          { inside: 9000, outside: 9000 },
        ],
      }).ports,
    ).toEqual(['9000:9000']);
  });
  test('uses the network of the machine without ports and without the network of the proxy', () => {
    const made = written({ network: 'host', ports: [{ inside: 8123, outside: 8123, web: true }] });
    expect(made).toMatchObject({ network_mode: 'host' });
    expect(made.ports).toBeUndefined();
    expect(made.networks).toBeUndefined();
  });
  test('writes rights, shared memory and folders that are only read', () => {
    const made = written({
      capabilities: ['NET_ADMIN'],
      sharedMemory: 512 * 2 ** 20,
      volumes: [
        { name: 'movies', path: '/movies', host: '/mnt/movies', readOnly: true },
        { name: 'config', path: '/config' },
      ],
    });
    expect(made).toMatchObject({
      cap_add: ['NET_ADMIN'],
      shm_size: '512m',
      volumes: ['/mnt/movies:/movies:ro', '/srv/appdata/shop/config:/config'],
    });
  });
});

describe('the owner of new folders', () => {
  const lab = { yaml: { parse: async (text: string) => JSON.parse(text) } } as never;
  const owners = (app: AppPlan, body: object) =>
    ownedFolders(lab, app, [
      { path: '/opt/shop/compose.yaml', before: '', after: JSON.stringify({ services: { shop: body } }) },
    ]);
  const volumes = [
    { name: 'data', path: '/data' },
    { name: 'movies', path: '/movies', host: '/mnt/movies', readOnly: true },
  ];
  const lines = ['/srv/appdata/shop/data:/data', '/mnt/movies:/movies:ro', 'cache:/cache'];
  test('is the one the image needs', async () =>
    expect(await owners(service({ owner: '472:0', volumes }), { volumes: lines })).toEqual([
      { path: '/srv/appdata/shop/data', owner: '472:0' },
    ]));
  test('is the user of the app when the image takes one', async () =>
    expect(await owners(service({ volumes }), { volumes: lines, environment: { PUID: '1001', PGID: '100' } })).toEqual([
      { path: '/srv/appdata/shop/data', owner: '1001:100' },
    ]));
  test('stays root when nothing is known', async () =>
    expect(await owners(service({ volumes }), { volumes: lines })).toEqual([]));
});
