import { fault, fixture, openPlugin, reply } from '@labstead/kit/test';
import { describe, expect, test, vi } from 'vitest';

vi.setConfig({ testTimeout: 30_000 });

const plugin = new URL('..', import.meta.url);
const answers = await fixture(new URL('./fixtures/mini.json', import.meta.url));
const open = (more: object = {}) => openPlugin(plugin, { answers: { ...answers, ...more } });
const nobody = 'labstead-does-not-exist';
const denied = {
  'POST /containers/create': reply(403, 'no'),
  [`POST /containers/${nobody}/start`]: reply(403, 'no'),
  [`POST /containers/${nobody}/stop`]: reply(403, 'no'),
  [`POST /containers/${nobody}/restart`]: reply(403, 'no'),
  [`POST /containers/${nobody}/exec`]: reply(403, 'no'),
  [`DELETE /containers/${nobody}`]: reply(403, 'no'),
};

describe('in the box, with recorded answers', () => {
  test('tells what it is connected to', async () => {
    await using docker = await open();
    expect(await docker.test()).toMatchObject({
      name: 'mini',
      same: expect.any(String),
      version: '29.10.2',
      about: expect.stringMatching(/^Docker, \d+ containers running$/),
    });
  });

  test('collects apps, containers, the machine and the platform', async () => {
    await using docker = await open();
    const { app, part, machine, platform } = await docker.collect('containers');
    const by = Object.fromEntries(app!.map((one) => [one.name, one]));
    expect(Object.keys(by).sort()).toEqual(
      [
        'Cloudflare Tunnel',
        'File Browser',
        'Home Assistant',
        'Jellyfin',
        'linkding',
        'Memos',
        'Seerr',
        'Traefik',
      ].sort(),
    );
    expect(by.Jellyfin).toMatchObject({
      id: 'media/jellyfin',
      state: 'running',
      version: '12.3',
      space: 'media',
      logo: 'jellyfin',
      category: 'Media',
      origin: 'compose',
      hosts: ['media.home.example'],
    });
    expect(by['Cloudflare Tunnel']).toMatchObject({
      state: 'down',
      problem: 'Docker could not start the container again',
    });
    expect(by.linkding).toMatchObject({ state: 'down', problem: 'Health check failed' });
    expect(by['File Browser']).toMatchObject({ state: 'stopped' });
    expect(part!.filter((one) => one.app === 'links/linkding').map(({ id }) => id)).toEqual([
      'linkding',
      'links-cache',
    ]);
    expect(part!.find(({ id }) => id === 'linkding').problem).toMatch(/^Health check failed: ./);
    expect(part!.find(({ id }) => id === 'links-cache')).toMatchObject({
      memoryLimit: 64 * 2 ** 20,
      memory: expect.any(Number),
    });
    expect(machine).toMatchObject([{ id: 'host', hostnames: ['mini'], arch: 'amd64' }]);
    expect(platform).toMatchObject([{ name: 'Docker', type: 'containers' }]);
  });

  test('hides what a proxy does not allow', async () => {
    await using docker = await open(denied);
    expect(((await docker.test()) as { cannot?: string[] }).cannot).toEqual([
      'start',
      'stop',
      'restart',
      'remove',
      'terminal',
      'run',
      'setup',
      'install',
      'updates',
    ]);
    const { app } = await docker.collect('containers');
    expect(app![0].cannot).toEqual(expect.arrayContaining(['start', 'stop', 'restart', 'setup']));
  });

  test('names the setting of the proxy when something is refused', async () => {
    await using docker = await open({ 'POST /containers/*': '' });
    await docker.collect('containers');
    const id = docker.stage.one('part', 'memos') as { id: string };
    const { Id } = (answers['GET /containers/json?all=true'] as { Id: string; Names: string[] }[]).find(
      ({ Names }) => Names[0] === '/memos',
    )!;
    docker.answer(`POST /containers/${Id}/stop`, reply(403, 'no'));
    await expect(docker.act('stop', id.id)).rejects.toThrow(
      'For a socket proxy, set POST=1, CONTAINERS=1 and ALLOW_STOP=1',
    );
  });

  test('explains a closed socket', async () => {
    await using docker = await open({ 'GET /version': fault('denied') });
    await expect(docker.test()).rejects.toMatchObject({ code: 'denied' });
  });

  test('a container that disappears while it is read is left out of nothing else', async () => {
    const gone = Object.keys(answers).find((key) => key.endsWith('/json') && key.startsWith('GET /containers/'))!;
    await using docker = await open({ [gone]: reply(404, { message: 'No such container' }) });
    expect((await docker.collect('containers')).app!.length).toBeGreaterThan(7);
  });
});
