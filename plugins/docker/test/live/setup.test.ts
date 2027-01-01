import type { Change, Setup, Variable } from '@labstead/sdk';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { bb, inspect, onHost, putFiles, readText } from './host.ts';
import { openLive } from './stage.ts';

const folder = '/opt/labstead-test/nasty';
const files = {
  'compose.yaml': `# the main file, comments must stay
name: labstead-nasty
x-common: &common
  restart: unless-stopped
  stop_signal: SIGKILL
  environment: &env
    TZ: Europe/Amsterdam # the clock
    SHARED: "yes"

include:
  - more/compose.yaml

services:
  web: # the site
    <<: *common
    extends:
      file: base.yaml
      service: base
    image: ${bb}:\${WEB_TAG:-1.38}
    container_name: labstead-nasty-web
    command: sh -c "mkdir -p /www; env > /www/index.html; exec httpd -f -p 80 -h /www"
    ports:
      - "\${WEB_PORT}:80"
    mem_limit: 64m
    labels:
      homepage.name: Nasty site
  other:
    <<: *common
    image: ${bb}:1.38
    container_name: labstead-nasty-other
    command: sleep 100000
  vpn:
    image: ${bb}:1.38
    container_name: labstead-nasty-vpn
    command: sleep 100000
    stop_signal: SIGKILL
  rider:
    image: ${bb}:1.38
    container_name: labstead-nasty-rider
    command: sleep 100000
    stop_signal: SIGKILL
    network_mode: service:vpn
  tool:
    image: ${bb}:1.38
    container_name: labstead-nasty-tool
    command: sleep 100000
    stop_signal: SIGKILL
    profiles: [tools]
    env_file: tool.env
    environment:
      - MODE=fast
      - DB_PASSWORD=\${DB_PASSWORD}
`,
  'compose.override.yaml': `services:
  other:
    cpus: 0.5
`,
  'base.yaml': `services:
  base:
    environment:
      BASE: from-base
    healthcheck:
      test: wget -q -O /dev/null http://127.0.0.1/
      interval: 1s
      retries: 5
`,
  'more/compose.yaml': `services:
  included:
    image: ${bb}:1.38
    container_name: labstead-nasty-included
    command: sleep 100000
    stop_signal: SIGKILL
`,
  'tool.env': 'FROM_FILE=one # note\nSECOND=two\n',
  '.env': "# values\nWEB_PORT=39180\nDB_PASSWORD='hush $1'\n",
};

const live = describe.skipIf(!process.env.DOCKER_LAB);

live('compose project with everything in it', () => {
  let stage: Awaited<ReturnType<typeof openLive>>;
  const part = (name: string) => stage.one('part', `labstead-nasty-${name}`);
  const read = async (name: string) =>
    (await stage.call(['setup', 'read'], [{ item: part(name) }], { timeoutMs: 60_000 })) as any;
  const plan = async (name: string, change: Partial<Setup>) =>
    (
      (await stage.call(['setup', 'plan'], [{ item: part(name), change }], { timeoutMs: 60_000 })) as {
        files: Change[];
      }
    ).files;
  const apply = (name: string, change: Partial<Setup>, changed: Change[]) =>
    stage.call(['setup', 'apply'], [{ item: part(name), change, files: changed }], { timeoutMs: 170_000 });
  const lines = ({ before, after }: Change) => {
    const [a, b] = [before.split('\n'), after.split('\n')];
    return { removed: a.filter((line) => !b.includes(line)), added: b.filter((line) => !a.includes(line)) };
  };

  beforeAll(async () => {
    await onHost(`docker rm -f $(docker ps -aq --filter name=labstead-nasty) 2>/dev/null; rm -rf ${folder}`);
    await putFiles(folder, files);
    await onHost(`cd ${folder} && docker compose --profile tools up -d 2>&1`);
    stage = await openLive();
    await stage.collect('containers');
  }, 90_000);
  afterAll(async () => {
    await onHost(`cd ${folder} && docker compose --profile tools down -t 1 -v 2>&1; rm -rf ${folder}`);
    await stage?.close();
  }, 60_000);

  test('reads settings, sources and locks', async () => {
    const { setup, locks, file } = await read('web');
    expect(setup).toMatchObject({
      image: `${bb}:1.38`,
      memory: 64 * 2 ** 20,
      cpu: null,
      wait: 5000,
      restart: 'always',
      reach: 'private',
    });
    expect(Object.fromEntries(setup.variables.map((one: Variable) => [one.name, one.value]))).toMatchObject({
      TZ: 'Europe/Amsterdam',
      BASE: 'from-base',
      SHARED: 'yes',
    });
    expect(locks.image).toBeUndefined();
    expect(file.path).toBe(`${folder}/compose.yaml`);
    expect(file.line).toBe(14);
    const tool = await read('tool');
    expect(tool.setup.variables).toEqual(
      expect.arrayContaining([
        { name: 'MODE', value: 'fast' },
        { name: 'FROM_FILE', value: 'one' },
        { name: 'DB_PASSWORD', secret: '.env' },
      ]),
    );
    expect(await stage.call(['setup', 'reveal'], [{ item: part('tool'), name: 'DB_PASSWORD' }])).toBe('hush $1');
  }, 60_000);

  test('plans only the lines that change', async () => {
    const [limit, tag, clock, tool, reach, cpu, included, same] = await Promise.all([
      plan('web', { memory: 128 * 2 ** 20 }),
      plan('web', { image: `${bb}:1.37` }),
      plan('web', {
        variables: [
          { name: 'TZ', value: 'UTC' },
          { name: 'BASE', value: 'from-base' },
          { name: 'SHARED', value: 'yes' },
        ],
      }),
      plan('tool', {
        variables: [
          { name: 'MODE', value: 'slow $5' },
          { name: 'FROM_FILE', value: 'a b' },
          { name: 'DB_PASSWORD', value: 'new' },
          { name: 'MORE', value: '1' },
        ],
      }),
      plan('web', { reach: 'local' }),
      plan('other', { cpu: 1.5 }),
      plan('included', { restart: 'always' }),
      plan('web', { memory: 64 * 2 ** 20, restart: 'always' }),
    ]);
    expect(limit.map(lines)).toEqual([{ removed: ['    mem_limit: 64m'], added: ['    mem_limit: 128m'] }]);
    expect(tag).toHaveLength(1);
    expect(tag[0]).toMatchObject({ path: `${folder}/.env`, after: `${files['.env']}WEB_TAG=1.37\n` });
    expect(clock).toHaveLength(1);
    expect(clock[0]!.after).toContain('TZ: Europe/Amsterdam # the clock');
    expect(clock[0]!.after).toContain('TZ: UTC');
    expect(Object.fromEntries(tool.map((file) => [file.path.split('/').at(-1), lines(file)]))).toEqual({
      '.env': { removed: ["DB_PASSWORD='hush $1'"], added: ['DB_PASSWORD=new'] },
      'tool.env': { removed: ['FROM_FILE=one # note', 'SECOND=two'], added: ["FROM_FILE='a b' # note"] },
      'compose.yaml': { removed: ['      - MODE=fast'], added: ['      - MODE=slow $$5', '      - MORE=1'] },
    });
    expect(reach.map(lines)[0]!.added).toEqual(['      - "127.0.0.1:${WEB_PORT}:80"']);
    expect(cpu).toMatchObject([
      { path: `${folder}/compose.override.yaml`, after: 'services:\n  other:\n    cpus: 1.5\n' },
    ]);
    expect(included[0]!.path).toBe(`${folder}/more/compose.yaml`);
    expect(included).toHaveLength(1);
    expect(same.length).toBeLessThanOrEqual(1);
  }, 60_000);

  test('finds faults before a file is saved', async () => {
    const text = files['compose.yaml'];
    const check = (after: string) =>
      stage.call(
        ['setup', 'check'],
        [{ item: part('web'), files: [{ path: `${folder}/compose.yaml`, before: text, after }] }],
        { timeoutMs: 60_000 },
      );
    const [good, unknown, broken] = await Promise.all([
      check(text),
      check(text.replace('mem_limit', 'memlimit')),
      check(text.replace('services:', 'services: [')),
    ]);
    expect(good).toEqual([]);
    expect(unknown).toMatchObject([{ path: `${folder}/compose.yaml`, text: expect.stringContaining('memlimit') }]);
    expect(broken).toMatchObject([{ line: expect.any(Number) }]);
  }, 60_000);

  test('applies a file that was edited by hand', async () => {
    const [change] = await plan('web', { restart: 'failure' });
    await apply('web', {}, [change!]);
    await stage.collect('containers');
    expect((await inspect('labstead-nasty-web')).HostConfig.RestartPolicy.Name).toBe('on-failure');
    await apply('web', {}, [{ ...change!, before: change!.after, after: change!.before }]);
    await stage.collect('containers');
  }, 120_000);

  test('applies, recreates riders, refuses stale files and goes back when a start fails', async () => {
    const changed = await plan('web', { image: `${bb}:1.37` });
    const other = (await inspect('labstead-nasty-other')).Id;
    await apply('web', { image: `${bb}:1.37` }, changed);
    expect((await inspect('labstead-nasty-web')).Config.Image).toBe(`${bb}:1.37`);
    expect((await inspect('labstead-nasty-other')).Id).toBe(other);
    await expect(apply('web', { image: `${bb}:1.37` }, changed)).rejects.toThrow(/changed in the meantime/);

    await stage.collect('containers');
    const vpn = await plan('vpn', { memory: 32 * 2 ** 20 });
    await apply('vpn', { memory: 32 * 2 ** 20 }, vpn);
    const [server, rider] = await Promise.all([inspect('labstead-nasty-vpn'), inspect('labstead-nasty-rider')]);
    expect(server.HostConfig.Memory).toBe(32 * 2 ** 20);
    expect(rider.HostConfig.NetworkMode).toBe(`container:${server.Id}`);
    expect(rider.State.Running).toBe(true);

    await stage.collect('containers');
    const text = await readText(`${folder}/compose.yaml`);
    const bad = {
      path: `${folder}/compose.yaml`,
      before: `${text}\n`,
      after: `${text.replace('exec httpd', 'exit 7; exec httpd')}\n`,
    };
    await expect(apply('web', { memory: 64 * 2 ** 20 }, [bad])).rejects.toThrow(
      /exit code 7.*The old version runs again/s,
    );
    expect(await readText(`${folder}/compose.yaml`)).toBe(text);
    const web = await inspect('labstead-nasty-web');
    expect(web.State.Running).toBe(true);
    expect(web.Config.Image).toBe(`${bb}:1.37`);
  }, 170_000);
});
