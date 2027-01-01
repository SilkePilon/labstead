import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inMock, onMock, whyIdle } from './lab.ts';
import { imageOf, publish } from './registry.ts';
import { UpdatesSite } from './site.ts';

const idle = await whyIdle('docker');
const nameOf = (name: string) => `labstead-updates-${name}`;
const folderOf = (name: string) => `/opt/stacks/${nameOf(name)}`;

interface Service {
  image: string;
  more?: string;
}
const stack = async (name: string, services: Record<string, Service>) => {
  const body = Object.entries(services).map(
    ([service, { image, more = '' }]) =>
      `  ${service}:\n    image: ${image} # installed by hand\n    container_name: ${nameOf(service)}\n    restart: unless-stopped\n${more}`,
  );
  await inMock(
    `mkdir -p ${folderOf(name)} && cat > ${folderOf(name)}/compose.yaml`,
    `# ${name} of this home\nservices:\n${body.join('')}`,
  );
  await inMock(`docker compose -f ${folderOf(name)}/compose.yaml up -d --pull always --quiet-pull 2>&1`);
};
const fileOf = (name: string) => inMock(`cat ${folderOf(name)}/compose.yaml`);
const running = async (service: string) =>
  onMock('inspect', '-f', '{{.Config.Image}} {{.State.Running}}', nameOf(service));
const clear = async () => {
  await inMock(
    `docker ps -aq --filter name=^/labstead-updates- | xargs -r docker rm -f -v; rm -rf /opt/stacks/labstead-updates-*; docker network ls -q --filter name=labstead-updates- | xargs -r docker network rm; true`,
  );
};

describe.skipIf(idle)(`updates on Docker${idle && `. ${idle}`}`, () => {
  const site = new UpdatesSite({ plugins: ['docker'] });
  const appOf = (service: string) =>
    site.until(`app of ${service}`, () => {
      const part = site.view.list('items:part').find(({ name }) => name === nameOf(service));
      return part?.app as string | undefined;
    });

  beforeAll(async () => {
    await clear();
    await Promise.all([
      publish('web', '1.0.0').then(() => publish('web', '1.0.1')),
      publish('api', '2.0.0').then(() => publish('api', '2.1.0', { fails: true })),
      publish('moving', 'latest', { version: '5.0.0' }),
      publish('shop-server', '3.0.0').then(() => publish('shop-server', '3.1.0')),
      publish('shop-worker', '3.0.0').then(() => publish('shop-worker', '3.1.0')),
    ]);
    await stack('web', { web: { image: imageOf('web', '1.0.0') } });
    await stack('api', { api: { image: imageOf('api', '2.0.0') } });
    await stack('moving', { moving: { image: imageOf('moving', 'latest') } });
    await stack('shop', {
      'shop-server': { image: imageOf('shop-server', '3.0.0') },
      'shop-worker': { image: imageOf('shop-worker', '3.0.0') },
    });
    await publish('moving', 'latest', { version: '5.1.0' });
    await site.open();
    await site.connected('docker');
  });
  afterAll(async () => {
    await site.close();
    await clear();
  });

  it.concurrent('installs a new version, keeps the file as it was and can go back', async () => {
    const id = await appOf('web');
    await site.check(id);
    expect(await site.offer(id, '1.0.1')).toMatchObject({
      installed: '1.0.0',
      size: 'patch',
      state: 'ready',
      grade: 'ok',
    });
    await site.install({ ids: [id], when: 'now' });
    const [done] = await site.ended(id);
    expect(done).toMatchObject({ state: 'installed', automatic: false, undo: true });
    expect(await running('web')).toBe(`${imageOf('web', '1.0.1')} true`);
    expect(await fileOf('web')).toContain(`image: ${imageOf('web', '1.0.1')} # installed by hand`);
    await site.owner.call('updates.undo', { id: done!.id });
    await site.until('rollback', async () => (await site.past(id))[0]?.state === 'rolledBack');
    expect(await running('web')).toBe(`${imageOf('web', '1.0.0')} true`);
  });

  it.concurrent('pulls a moving tag again and names its versions', async () => {
    const id = await appOf('moving');
    const before = await fileOf('moving');
    await site.check(id);
    expect(await site.offer(id, '5.1.0')).toMatchObject({ installed: '5.0.0', size: 'minor' });
    await site.install({ ids: [id], when: 'now' });
    expect((await site.ended(id))[0]).toMatchObject({ state: 'installed' });
    expect(await onMock('exec', nameOf('moving'), 'printenv', 'RELEASE')).toBe('5.1.0');
    expect(await fileOf('moving')).toBe(before);
  });

  it.concurrent('goes back by itself when the new version does not run, and skips it', async () => {
    const id = await appOf('api');
    await site.check(id);
    await site.offer(id, '2.1.0');
    await site.install({ ids: [id], when: 'now' });
    const [done] = await site.ended(id);
    expect(done).toMatchObject({ state: 'rolledBack' });
    expect(done!.problem).toContain('exit code 1');
    expect(await running('api')).toBe(`${imageOf('api', '2.0.0')} true`);
    expect(await fileOf('api')).toContain(imageOf('api', '2.0.0'));
    expect((await site.offer(id)).state).toMatch(/rolledBack|skipped/);
  });

  it.concurrent('updates the services of one app together', async () => {
    const id = await appOf('shop-server');
    expect(await appOf('shop-worker')).toBe(id);
    await site.check(id);
    expect((await site.offer(id, '3.1.0')).target.id).toBe(id);
    await site.install({ ids: [id], when: 'now' });
    expect((await site.ended(id))[0]).toMatchObject({ state: 'installed' });
    expect(await running('shop-server')).toBe(`${imageOf('shop-server', '3.1.0')} true`);
    expect(await running('shop-worker')).toBe(`${imageOf('shop-worker', '3.1.0')} true`);
  });
});
