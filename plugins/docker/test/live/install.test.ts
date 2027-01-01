import type { AppPlan, Change } from '@labstead/sdk';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { bb, inspect, onHost } from './host.ts';
import { openLive } from './stage.ts';

const image = `${bb}:1.38`;
const app: AppPlan = {
  id: 'labstead-shop',
  name: 'Labstead shop',
  services: [
    {
      name: 'labstead-shop',
      image,
      command: [
        'sh',
        '-c',
        'mkdir -p /www; echo "$GREETING" > /www/index.html; trap exit TERM; httpd -p 80 -h /www; sleep 100000 & wait',
      ],
      ports: [{ inside: 80, outside: 8096, web: true }],
      volumes: [{ name: 'config', path: '/config' }],
      variables: [
        { name: 'GREETING', value: 'costs $5' },
        { name: 'ADMIN_PASSWORD', value: "it's $ecret" },
        { name: 'PUID' },
        { name: 'TZ' },
      ],
      needs: ['db'],
      memory: 64 * 2 ** 20,
    },
    {
      name: 'db',
      image,
      command: ['sh', '-c', 'touch /tmp/up; trap exit TERM; sleep 100000 & wait'],
      health: { command: 'test -e /tmp/up' },
      volumes: [{ name: 'data', path: '/data' }],
    },
  ],
};

describe.skipIf(!process.env.DOCKER_LAB)('installing an app', () => {
  let stage: Awaited<ReturnType<typeof openLive>>;
  const call = (path: string, args: object) => stage.call(path.split('.'), [args], { timeoutMs: 90_000 });
  beforeAll(async () => {
    stage = await openLive();
    await stage.collect('containers');
  }, 30_000);
  afterAll(async () => {
    await onHost(
      'docker rm -fv $(docker ps -aq --filter name=labstead-shop) 2>/dev/null; rm -rf /opt/stacks/labstead-shop* /opt/appdata/labstead-shop* /opt/appdata/labstead-broken*; docker network rm labstead-shop_default 2>/dev/null; true',
    );
    await stage?.close();
  }, 30_000);

  test('writes a project, starts it and removes it with its data', async () => {
    const machine = stage.one('machine', 'host');
    const { files, warnings } = (await call('installer.plan', { machine, app })) as {
      files: Change[];
      warnings: string[];
    };
    expect(files.map(({ path }) => path)).toEqual([
      '/opt/stacks/labstead-shop/compose.yaml',
      '/opt/stacks/labstead-shop/.env',
    ]);
    expect(warnings).toEqual(['Port 8096 is used by jellyfin, so Labstead shop gets port 8097']);
    expect(files[0]!.after).toContain('/opt/appdata/labstead-shop/config:/config');
    expect(files[0]!.after).toContain('TZ: Europe/Amsterdam');
    expect(files[0]!.after).toContain('external: true');
    expect(files[0]!.after).not.toContain('ecret');
    await call('installer.install', { machine, app, files });
    const shop = await inspect('labstead-shop');
    expect(shop.Config.Env).toEqual(
      expect.arrayContaining(['GREETING=costs $5', "ADMIN_PASSWORD=it's $ecret", 'PUID=1000']),
    );
    expect(Object.keys(shop.NetworkSettings.Networks).sort()).toEqual(['labstead-shop_default', 'proxy']);
    await stage.collect('containers');
    const found = stage.one('app', 'labstead-shop/labstead-shop');
    expect(found).toMatchObject({ name: 'Labstead shop', state: 'running' });
    await call('installer.remove', { item: found, data: true });
    expect(
      await onHost(
        'docker ps -a --format {{.Names}} | grep labstead-shop || true; ls -d /opt/stacks/labstead-shop /opt/appdata/labstead-shop/* 2>/dev/null || true',
      ),
    ).toBe('');
  }, 110_000);

  test('cleans up when the app does not start', async () => {
    const machine = stage.one('machine', 'host');
    const broken: AppPlan = {
      id: 'labstead-broken',
      name: 'Broken',
      services: [{ name: 'web', image, command: ['sh', '-c', 'echo no config found; exit 4'] }],
    };
    const { files } = (await call('installer.plan', { machine, app: broken })) as { files: Change[] };
    await expect(call('installer.install', { machine, app: broken, files })).rejects.toThrow(
      /Broken was not installed.*exit code 4.*no config found/s,
    );
    expect(
      await onHost(
        'docker ps -a --format {{.Names}} | grep labstead-broken || true; ls -d /opt/stacks/labstead-broken 2>/dev/null || true',
      ),
    ).toBe('');
  }, 60_000);

  test('answers questions', async () => {
    const jellyfin = stage.one('app', 'media/jellyfin');
    const ask = (id: string, item?: object) => call(`questions.${id}.run`, { item, input: {} }) as Promise<any>;
    const [networks, ports, space, layers, image_, files, processes] = await Promise.all([
      ask('networks'),
      ask('ports'),
      ask('space'),
      ask('layers', jellyfin),
      ask('image', jellyfin),
      ask('composeFile', stage.one('app', 'dns/pihole')),
      ask('processes', jellyfin),
    ]);
    expect(networks.find(({ name }: any) => name === 'proxy').containers).toContain('traefik');
    expect(ports).toContainEqual({
      port: 8096,
      protocol: 'TCP',
      container: 'jellyfin',
      app: 'Jellyfin',
      inside: 8096,
      open: true,
    });
    expect(space.length).toBeGreaterThan(20);
    expect(layers.length).toBeGreaterThan(5);
    expect(image_).toMatchObject({ architecture: 'linux/amd64', digest: expect.stringMatching(/^sha256:/) });
    expect(files[0].text).toContain('${PIHOLE_PASSWORD}');
    expect(processes[0].command).toMatch(/jellyfin/);
  }, 60_000);
});
