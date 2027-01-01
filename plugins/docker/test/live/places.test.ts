import type { Change } from '@labstead/sdk';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { bb, inspect, onHost } from './host.ts';
import { openLive } from './stage.ts';

const cli = 'public.ecr.aws/docker/library/docker:29-cli';
const service = (name: string) =>
  `services:\\n  ${name}:\\n    image: ${bb}:1.38\\n    container_name: labstead-place-${name}\\n    command: sleep 100000\\n    stop_signal: SIGKILL\\n    mem_limit: 20m\\n    volumes: [./data:/data]\\n`;

describe.skipIf(!process.env.DOCKER_LAB)('projects in unusual places', () => {
  let stage: Awaited<ReturnType<typeof openLive>>;
  const call = (path: string, args: object) => stage.call(['setup', path], [args], { timeoutMs: 60_000 });
  beforeAll(async () => {
    await onHost(`docker rm -f $(docker ps -aq --filter name=labstead-place) 2>/dev/null; docker volume create labstead-place-data
docker run --rm -v labstead-place-data:/data -v /var/run/docker.sock:/var/run/docker.sock ${cli} sh -c 'mkdir -p /data/compose/3 && cd /data/compose/3 && printf "${service('hidden')}" > docker-compose.yml && docker compose -p labstead-place up -d' 2>&1
docker run -d --name labstead-place-portainer -v labstead-place-data:/data ${bb}:1.38 sleep 100000
mkdir -p /opt/labstead-test/home/.git /opt/labstead-test/home/stacks/app && cd /opt/labstead-test/home && printf '[remote "origin"]\\n url = git@git.example.com:alex/home.git\\n' > .git/config
cd stacks/app && printf "${service('tracked')}" > compose.yaml && docker compose -p labstead-place-tracked up -d 2>&1
mkdir -p /opt/labstead-test/lost && cd /opt/labstead-test/lost && printf "${service('lost').replace('    volumes: [./data:/data]\\n', '')}" > compose.yaml && docker compose -p labstead-place-lost up -d 2>&1 && rm -rf /opt/labstead-test/lost`);
    stage = await openLive();
    await stage.collect('containers');
  }, 60_000);
  afterAll(async () => {
    await onHost(
      'docker rm -f $(docker ps -aq --filter name=labstead-place); docker volume rm labstead-place-data; docker network rm labstead-place_default labstead-place-tracked_default labstead-place-lost_default; rm -rf /opt/labstead-test/home',
    );
    await stage?.close();
  }, 30_000);

  test('a file inside the volume of Portainer', async () => {
    const item = stage.one('part', 'labstead-place-hidden');
    const change = { memory: 30 * 2 ** 20 };
    const { files } = (await call('plan', { item, change })) as { files: Change[] };
    expect(files).toMatchObject([
      { path: '/data/compose/3/docker-compose.yml', after: expect.stringContaining('mem_limit: 30m') },
    ]);
    const before = await inspect('labstead-place-hidden');
    await call('apply', { item, change, files });
    const after = await inspect('labstead-place-hidden');
    expect(after.HostConfig.Memory).toBe(30 * 2 ** 20);
    expect(after.Mounts.map(({ Source }: { Source: string }) => Source)).toEqual(
      before.Mounts.map(({ Source }: { Source: string }) => Source),
    );
    expect(
      await onHost('cat /var/lib/docker/volumes/labstead-place-data/_data/compose/3/docker-compose.yml'),
    ).toContain('mem_limit: 30m');
  }, 60_000);

  test('a file in a git checkout', async () => {
    const { items } = await stage.collect('repos');
    expect(items.app).toContainEqual({
      id: 'labstead-place-tracked/tracked',
      repo: 'https://git.example.com/alex/home',
      repoPath: 'stacks/app/compose.yaml',
    });
  }, 30_000);

  test('a project whose folder is gone', async () => {
    const item = stage.one('part', 'labstead-place-lost');
    const change = { variables: [{ name: 'NEW', value: '1' }] };
    expect(await call('plan', { item, change })).toEqual({ files: [] });
    await call('apply', { item, change, files: [] });
    const after = await inspect('labstead-place-lost');
    expect(after.Config.Env).toContain('NEW=1');
    expect(after.Config.Labels['com.docker.compose.project']).toBe('labstead-place-lost');
  }, 60_000);
});
