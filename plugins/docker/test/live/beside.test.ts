import type { RunChunk, RunOptions } from '@labstead/sdk';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { bb, inspect, onHost } from './host.ts';
import { openLive } from './stage.ts';

const old = process.env.DOCKER_LAB_POSTGRES ?? 'postgres:17.12-alpine';
const fresh = 'public.ecr.aws/docker/library/postgres:18-alpine';
const name = 'labstead-pg';
const beside = `labstead-beside-${name}-upgrade`;
const secret = `it's $ecret`;

describe.skipIf(!process.env.DOCKER_LAB)('a second container beside a database', () => {
  let stage: Awaited<ReturnType<typeof openLive>>;
  const item = (id = name) => stage.one('part', id);
  const read = async (path: string, args: object, signal?: AbortSignal) => {
    const ran = { out: '', err: '', code: -1 };
    const chunks = (await stage.call(path.split('.'), [args], {
      timeoutMs: 100_000,
      ...(signal ? { signal } : {}),
    })) as AsyncIterable<RunChunk>;
    for await (const chunk of chunks) {
      if ('code' in chunk) ran.code = chunk.code;
      else if ('err' in chunk) ran.err += chunk.err;
      else ran.out += chunk.out;
    }
    return ran;
  };
  const inPart = (command: string, options: RunOptions = {}) => read('runner.run', { item: item(), command, options });
  const inBeside = (command: string, options: RunOptions = {}) =>
    read('beside.run', { item: item(), name: 'upgrade', command, options });
  const start = (id: string, image: string, called = 'upgrade') =>
    stage.call(['beside', 'start'], [{ item: item(id), name: called, image }], { timeoutMs: 100_000 }) as Promise<{
      host: string;
    }>;
  const stop = (id = name, called = 'upgrade') => stage.call(['beside', 'stop'], [{ item: item(id), name: called }]);

  beforeAll(async () => {
    await onHost(`docker rm -fv $(docker ps -aq --filter name=labstead-pg --filter name=labstead-beside) 2>/dev/null
docker network create labstead-pg-one; docker network create labstead-pg-two; mkdir -p /opt/labstead-pg
docker create --name ${name} --pull never --network labstead-pg-one -e POSTGRES_PASSWORD="it's \\$ecret" -p 39190:5432 --memory 300m --cap-drop MKNOD --security-opt no-new-privileges --shm-size 80m -v labstead-pg-data:/var/lib/postgresql/data -v /opt/labstead-pg:/extra:ro -v /nameless ${old}
docker network connect labstead-pg-two ${name}; docker start ${name}
docker run -d --name ${name}-plain --stop-signal KILL ${bb}:1.38 httpd -f -p 80; docker run -d --name ${name}-alone --network none --stop-signal KILL ${bb}:1.38 httpd -f -p 80
until docker exec ${name} pg_isready -h 127.0.0.1 -U postgres -q; do sleep 0.5; done`);
    stage = await openLive();
    await stage.collect('containers');
  }, 60_000);
  afterAll(async () => {
    await onHost(
      'docker rm -fv $(docker ps -aq --filter name=labstead-pg --filter name=labstead-beside); docker volume rm labstead-pg-data; docker network rm labstead-pg-one labstead-pg-two; rm -rf /opt/labstead-pg',
    );
    await stage?.close();
  }, 30_000);

  test('commands run in the container, with input, variables and exit codes', async () => {
    expect(await inPart('echo "$POSTGRES_PASSWORD $MORE"; echo oops >&2; exit 7', { env: { MORE: 'x' } })).toEqual({
      out: `${secret} x\n`,
      err: 'oops\n',
      code: 7,
    });
    expect(
      await inPart('psql -q -U postgres', {
        input:
          'create table numbers as select n, md5(n::text) as word from generate_series(1, 200000) n;\nselect count(*) from numbers;',
      }),
    ).toMatchObject({ out: expect.stringContaining('200000'), code: 0 });
    const codes = [0, 1, 7, 127, 130, 138, 143, 255];
    expect(await Promise.all(codes.map(async (code) => (await inPart(`exit ${code}`)).code))).toEqual(codes);
    expect((await inPart('wc -c', { input: 'x'.repeat(3_000_000) })).out.trim()).toBe('3000000');
    expect((await inPart('head -c 3000000 /dev/zero | tr "\\0" y')).out).toHaveLength(3_000_000);
  }, 60_000);

  test('a command that nobody listens to ends, the container goes on', async () => {
    const before = await inspect(name);
    for (const input of ['', 'while sleep 1; do echo loop; done']) {
      const stopping = new AbortController();
      setTimeout(() => stopping.abort(), 2500);
      await expect(
        read(
          'runner.run',
          { item: item(), command: input ? 'sh' : 'while sleep 1; do echo loop; done', options: { input } },
          stopping.signal,
        ),
      ).rejects.toThrow();
    }
    await expect
      .poll(() => onHost(`docker top ${name} | grep -c 'sleep 1' || true`), { timeout: 12_000, interval: 500 })
      .toBe('0');
    expect((await inspect(name)).State).toMatchObject({ Running: true, StartedAt: before.State.StartedAt });
    expect(await onHost(`docker logs ${name} 2>&1 | grep -c 'terminated by signal' || true`)).toBe('0');
    expect(await onHost(`docker top ${name} -eo pid,args | grep -vc postgres`)).toBe('1');
  }, 40_000);

  test('a newer database takes over the data', async () => {
    const anonymous = () => onHost(`docker volume ls -q | grep -cE '^[0-9a-f]{64}$' || true`);
    const volumes = await anonymous();
    const { host } = await start(name, fresh);
    expect(host).toBe(name);
    const [part, second] = await Promise.all([inspect(name), inspect(beside)]);
    expect(second.HostConfig).toMatchObject({
      Memory: part.HostConfig.Memory,
      CapDrop: part.HostConfig.CapDrop,
      ShmSize: part.HostConfig.ShmSize,
      SecurityOpt: part.HostConfig.SecurityOpt,
      AutoRemove: true,
      RestartPolicy: { Name: 'no' },
    });
    expect(second.HostConfig.PortBindings ?? {}).toEqual({});
    expect(Object.keys(second.NetworkSettings.Networks).sort()).toEqual(['labstead-pg-one', 'labstead-pg-two']);
    const places = ({ Mounts }: any) => Mounts.map(({ Source, Destination }: any) => `${Source} ${Destination}`).sort();
    expect(places(second)).toEqual(expect.arrayContaining(places(part)));
    expect(second.Mounts.find(({ Destination }: any) => Destination === '/extra').RW).toBe(true);
    await stage.collect('containers');
    expect(stage.all('part').map(({ id }) => id)).not.toContain(beside);

    const ran = await inBeside(
      `set -e
id -u; postgres --version; echo "$PG_MAJOR $POSTGRES_PASSWORD"
as() { su-exec postgres "$@" 2>/dev/null || gosu postgres "$@"; }
export PGPASSWORD="$POSTGRES_PASSWORD"; new=/var/lib/postgresql/data/new; mkdir "$new"; chown postgres "$new"; printf %s "$PGPASSWORD" > /tmp/password; chmod 644 /tmp/password
as initdb -D "$new" -U postgres --pwfile=/tmp/password > /dev/null
as pg_ctl -D "$new" -w -l /tmp/log start > /dev/null
pg_dump -h ${host} -U postgres | psql -q -h 127.0.0.1 -U postgres > /dev/null
psql -At -h 127.0.0.1 -U postgres -c 'select count(*), md5(string_agg(word, null order by n)) from numbers'
as pg_ctl -D "$new" -w -t 20 stop > /dev/null; echo stopped`,
    );
    expect(ran, ran.err).toMatchObject({ code: 0 });
    const [id, version, variables, sum, last] = ran.out.trim().split('\n');
    expect([id, version, variables, last]).toEqual([
      '0',
      expect.stringMatching(/PostgreSQL\) 18/),
      `18 ${secret}`,
      'stopped',
    ]);
    expect(sum).toBe(
      (
        await inPart(`psql -At -U postgres -c "select count(*), md5(string_agg(word, null order by n)) from numbers"`)
      ).out.trim(),
    );
    expect((await inPart('cat /var/lib/postgresql/data/new/PG_VERSION')).out.trim()).toBe('18');

    await start(name, fresh);
    expect((await inspect(beside)).Id).not.toBe(second.Id);
    await stop();
    await stop();
    await expect(inBeside('true')).rejects.toThrow('There is no container "upgrade" beside labstead-pg');
    expect((await inspect(name)).State.Running).toBe(true);
    expect((await inPart('ls -d /nameless; psql -At -U postgres -c "select count(*) from numbers"')).out).toBe(
      '/nameless\n200000\n',
    );
    expect(await onHost(`docker logs ${name} 2>&1 | grep -c 'terminated by signal' || true`)).toBe('0');
    expect(await anonymous()).toBe(volumes);
  }, 110_000);

  test('the part is reached on the default network and without one', async () => {
    const image = `${bb}:1.37`;
    for (const id of [`${name}-plain`, `${name}-alone`]) {
      const { host } = await start(id, image, 'look');
      const ran = await read('beside.run', {
        item: item(id),
        name: 'look',
        command: `wget -S -O /dev/null http://${host}/ 2>&1 | grep HTTP/`,
        options: {},
      });
      expect(ran.out, id).toContain('404');
      await stop(id, 'look');
    }
    await expect(start(`${name}-plain`, 'public.ecr.aws/docker/library/hello-world:latest', 'look')).rejects.toThrow(
      /hello-world:latest beside labstead-pg-plain/,
    );
    expect(await onHost('docker ps -aq --filter name=labstead-beside')).toBe('');
  }, 60_000);
});
