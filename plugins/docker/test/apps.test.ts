import { describe, expect, test } from 'vitest';
import { findAddresses } from '../src/apps/addresses.ts';
import { groupUnits } from '../src/apps/group.ts';
import { readGiven } from '../src/apps/labels.ts';
import { joinStates, readState } from '../src/apps/state.ts';
import { readVersion } from '../src/apps/version.ts';
import { everyOf, findJobs } from '../src/collect/jobs.ts';
import { findLeftovers } from '../src/collect/volumes.ts';
import { appsOf, unit } from './units.ts';

describe('apps as people know them', () => {
  test('an app with databases and workers is one app', () => {
    const project = 'immich';
    expect(
      appsOf([
        unit('immich_server', {
          project,
          service: 'immich-server',
          image: 'ghcr.io/immich-app/immich-server:release',
          needs: ['redis', 'database'],
          ports: [2283],
        }),
        unit('immich_machine_learning', {
          project,
          service: 'immich-machine-learning',
          image: 'ghcr.io/immich-app/immich-machine-learning:release',
        }),
        unit('immich_redis', {
          project,
          service: 'redis',
          image:
            'docker.io/valkey/valkey:8-bookworm@sha256:42cba146593a5ea9a622002c1b7cba5da7be248650cbb64ecb9c6c33d29794b1',
        }),
        unit('immich_postgres', {
          project,
          service: 'database',
          image: 'ghcr.io/immich-app/postgres:14-vectorchord0.3.0',
        }),
      ]),
    ).toEqual({ Immich: ['immich_server', 'immich_machine_learning', 'immich_redis', 'immich_postgres'] });
  });

  test('a stack with several services is several apps, a VPN for one of them is a part', () => {
    const project = 'media';
    const apps = appsOf([
      unit('jellyfin', { project, image: 'jellyfin/jellyfin:12.3', ports: [8096] }),
      unit('sonarr', { project, image: 'lscr.io/linuxserver/sonarr:latest', ports: [8989], needs: ['prowlarr'] }),
      unit('prowlarr', { project, image: 'lscr.io/linuxserver/prowlarr:latest', ports: [9696] }),
      unit('qbittorrent', {
        project,
        image: 'lscr.io/linuxserver/qbittorrent:latest',
        mode: 'container:gluetun-id',
        needs: ['gluetun'],
      }),
      unit('gluetun', { project, image: 'qmcgaw/gluetun:v3', ports: [8080] }),
    ]);
    expect(apps).toEqual({
      Jellyfin: ['jellyfin'],
      Sonarr: ['sonarr'],
      Prowlarr: ['prowlarr'],
      qBittorrent: ['qbittorrent', 'gluetun'],
    });
  });

  test('a helper that several apps share is an app itself', () => {
    const project = 'downloads';
    const through = { project, mode: 'container:gluetun-id' };
    const apps = appsOf([
      unit('qbittorrent', { ...through, image: 'lscr.io/linuxserver/qbittorrent' }),
      unit('sabnzbd', { ...through, image: 'lscr.io/linuxserver/sabnzbd' }),
      unit('gluetun', { project, image: 'qmcgaw/gluetun' }),
    ]);
    expect(Object.values(apps)).toEqual([['qbittorrent'], ['sabnzbd'], ['gluetun']]);
  });

  test('an unknown project is one app with the name of the project', () => {
    const project = 'house-planner';
    expect(
      appsOf([
        unit('house-planner-api-1', { project, service: 'api', image: 'house-planner-api', needs: ['db'] }),
        unit('house-planner-web-1', {
          project,
          service: 'web',
          image: 'house-planner-web',
          needs: ['api'],
          ports: [3100],
        }),
        unit('house-planner-worker-1', { project, service: 'worker', image: 'house-planner-worker', needs: ['db'] }),
        unit('house-planner-db-1', { project, service: 'db', image: 'postgres:17' }),
      ]),
    ).toEqual({
      'House planner': ['house-planner-web-1', 'house-planner-api-1', 'house-planner-worker-1', 'house-planner-db-1'],
    });
  });

  test('plain containers find their database by variable or name', () => {
    const apps = appsOf([
      unit('nextcloud', { image: 'nextcloud:34', env: { MYSQL_HOST: 'nc-sql:3306' }, ports: [8087] }),
      unit('nc-sql', { image: 'mariadb:11' }),
      unit('paperless', { image: 'ghcr.io/paperless-ngx/paperless-ngx', ports: [8000] }),
      unit('paperless-redis', { image: 'redis:8' }),
      unit('postgres', { image: 'postgres:17', ports: [5432] }),
      unit('blog', { image: 'nginx:1.29', ports: [[8200, 80]] }),
    ]);
    expect(apps).toMatchObject({
      Nextcloud: ['nextcloud', 'nc-sql'],
      'Paperless-ngx': ['paperless', 'paperless-redis'],
      Blog: ['blog'],
    });
    expect(Object.values(apps)).toContainEqual(['postgres']);
  });

  test('two copies of one service keep their own names, labels win', () => {
    const image = 'jellyfin/jellyfin';
    expect(Object.keys(appsOf([unit('jellyfin', { image }), unit('jellyfin-kids', { image })]))).toEqual([
      'Jellyfin',
      'Jellyfin kids',
    ]);
    expect(Object.keys(appsOf([unit('x', { image, labels: { 'homepage.name': 'Cinema' } })]))).toEqual(['Cinema']);
  });

  test('ids stay the same when a container is made again', () => {
    const one = groupUnits([unit('web-1', { project: 'blog', service: 'web', image: 'ghost:6' })]);
    expect(one.map(({ id, space }) => [id, space])).toEqual([['blog/web', 'blog']]);
  });
});

describe('states', () => {
  const policy = (Name: string) => ({ HostConfig: { RestartPolicy: { Name } } });
  test.each([
    [
      'a stop by hand',
      { state: 'exited', details: { ...policy('unless-stopped'), State: { ExitCode: 1 } } },
      { state: 'stopped' },
    ],
    ['a job that ended well', { state: 'exited', details: policy('no') }, { state: 'stopped', exitCode: 0 }],
    [
      'a crash',
      { state: 'exited', details: { ...policy('no'), State: { ExitCode: 3 } } },
      { state: 'down', problem: 'Exit code 3' },
    ],
    [
      'out of memory',
      { state: 'exited', details: { ...policy('no'), State: { ExitCode: 137, OOMKilled: true } } },
      { state: 'down', problem: 'Out of memory' },
    ],
    [
      'an old failure',
      { state: 'exited', details: { ...policy('no'), State: { ExitCode: 3, FinishedAt: '2026-01-01T00:00:00Z' } } },
      { state: 'stopped' },
    ],
    [
      'a crash loop',
      { state: 'restarting', status: 'Restarting (255) 3 seconds ago', details: { State: { ExitCode: 255 } } },
      { state: 'down', problem: 'Exit code 255, restarts again and again' },
    ],
    [
      'a failing check',
      {
        status: 'Up 2 hours (unhealthy)',
        details: {
          State: {
            Health: { Status: 'unhealthy', Log: [{ Start: '', End: '', ExitCode: 7, Output: 'curl: (7) refused\n' }] },
          },
        },
      },
      { state: 'down', problem: 'Health check failed', detail: 'curl: (7) refused' },
    ],
    [
      'a start',
      { status: 'Up 1 second (health: starting)', details: { State: { StartedAt: new Date().toISOString() } } },
      { state: 'starting' },
    ],
    ['a pause', { state: 'paused' }, { state: 'stopped', problem: 'Paused' }],
  ])('%s', (_name, given, wanted) => {
    expect(readState(unit('x', { image: 'x', ...given }))).toMatchObject(wanted);
  });

  test('a broken part makes the app broken, a finished job does not', () => {
    const fine = { state: 'running' } as const;
    expect(joinStates(fine, [{ name: 'setup', condition: { state: 'stopped' } }])).toEqual(fine);
    expect(joinStates(fine, [{ name: 'db', condition: { state: 'down', problem: 'Exit code 1' } }])).toEqual({
      state: 'down',
      problem: 'db: Exit code 1',
    });
  });
});

test('versions come from the tag, a label or the image, never from the base image', () => {
  const read = (image: string, labels = {}, env = {}) => readVersion({ image, labels, env });
  expect(read('jellyfin/jellyfin:12.3')).toBe('12.3');
  expect(
    read('lscr.io/linuxserver/sonarr:latest', {
      build_version: 'Linuxserver.io version:- 4.0.19.2979-ls301 Build-date:- x',
    }),
  ).toBe('4.0.19.2979');
  expect(
    read('example/app', { 'org.opencontainers.image.version': '24.04', 'org.opencontainers.image.ref.name': 'ubuntu' }),
  ).toBe('latest');
  expect(read('redis:8', {}, { REDIS_VERSION: '8.8.6' })).toBe('8.8.6');
  expect(read('grafana/grafana@sha256:abc', { 'org.opencontainers.image.version': '13.3.4' })).toBe('13.3.4');
});

describe('addresses', () => {
  const find = (name: string, given: Parameters<typeof unit>[1], ips = ['192.0.2.10']) =>
    findAddresses(groupUnits([unit(name, given)])[0]!, { ips });
  test('the port of the site is chosen', () => {
    expect(find('pihole', { image: 'pihole/pihole', ports: [53, [8081, 80]] })).toMatchObject({
      link: 'http://192.0.2.10:8081',
    });
    expect(find('ha', { image: 'ghcr.io/home-assistant/home-assistant', mode: 'host' })).toMatchObject({
      link: 'http://192.0.2.10:8123',
      addresses: ['192.0.2.10:8123'],
    });
    expect(find('x', { image: 'x' }, [])).toEqual({ addresses: [], hosts: [] });
  });
  test('labels of proxies and dashboards are read', () => {
    const image = 'x';
    expect(
      find('a', {
        image,
        labels: {
          'traefik.http.routers.a.rule': 'Host(`a.example.com`) || Host(`b.example.com`)',
          'traefik.http.routers.a.entrypoints': 'websecure',
        },
      }),
    ).toMatchObject({
      link: 'https://a.example.com',
      hosts: ['a.example.com', 'b.example.com'],
    });
    expect(
      find('b', { image, labels: { caddy: 'c.example.com, d.example.com', 'caddy.reverse_proxy': '{{upstreams 80}}' } })
        .hosts,
    ).toEqual(['c.example.com', 'd.example.com']);
    expect(
      find('c', { image, ports: [[8300, 80]], labels: { 'net.unraid.docker.webui': 'http://[IP]:[PORT:80]/admin' } })
        .link,
    ).toBe('http://192.0.2.10:8300/admin');
    expect(find('d', { image, labels: { 'homepage.href': 'https://x.example.com' } }).link).toBe(
      'https://x.example.com',
    );
  });
});

test('jobs of Ofelia are found in labels', () => {
  const all = [
    unit('web', {
      image: 'x',
      labels: {
        'ofelia.enabled': 'true',
        'ofelia.job-exec.clean-up.schedule': '@every 1h30m',
        'ofelia.job-exec.clean-up.command': 'rm x',
      },
    }),
    unit('ofelia', {
      image: 'mcuadros/ofelia',
      labels: {
        'ofelia.job-run.night.schedule': '0 3 * * *',
        'ofelia.job-run.night.container': 'web',
        'ofelia.job-exec.lost.schedule': '@daily',
      },
    }),
  ];
  expect(findJobs(all).map(({ id, name, schedule, command }) => [id, name, schedule, command])).toEqual([
    ['web/job-exec.clean-up', 'Clean up', '@every 1h30m', 'rm x'],
    ['ofelia/job-run.night', 'Night', '0 3 * * *', undefined],
  ]);
  expect([everyOf('@every 1h30m'), everyOf('@daily'), everyOf('0 3 * * *')]).toEqual([
    5_400_000,
    86_400_000,
    undefined,
  ]);
});

test('the previous image of an app is kept, the one of a removed app is unused', () => {
  const image = (Id: string, tag: string) => ({
    Id,
    RepoTags: [tag],
    RepoDigests: [`${tag}@x`],
    Created: 1,
    Size: 5,
    Labels: null,
  });
  const web = unit('Web_1', { image: 'x' });
  const disk = {
    images: [image('a', 'labstead/previous:web-1'), image('b', 'labstead/previous:gone'), image('c', 'redis:8')],
    containers: [],
    volumes: [],
    cache: [],
  };
  expect(
    findLeftovers(disk, { list: [web.seen], helpers: [], units: [web], groups: [] }).images.map(({ Id }) => Id),
  ).toEqual(['b', 'c']);
});
test('icons of dashboards are read, as a name and as an address', () => {
  const address = 'https://files.example.com/shop-icon.png';
  expect(readGiven({ 'homepage.icon': 'sh-shop.svg' })).toEqual({ logo: 'shop' });
  expect(readGiven({ 'homepage.icon': 'mdi-cart' })).toEqual({});
  expect(readGiven({ 'homepage.icon': 'mdi-cart', 'net.unraid.docker.icon': address }).icon).toBe(address);
  for (const label of ['homarr.icon', 'homepage.icon', 'glance.icon', 'net.unraid.docker.icon'])
    expect(readGiven({ [label]: address })).toEqual({ logo: 'shop-icon', icon: address });
});
