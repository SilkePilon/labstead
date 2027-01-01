import type { LogLine } from '@labstead/sdk';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { kubeconfig, type OpenCluster, openCluster } from './cluster.ts';

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe.skipIf(!kubeconfig).concurrent('on a real cluster', { timeout: 120_000 }, () => {
  let cluster: OpenCluster;
  beforeAll(async () => {
    cluster = await openCluster();
    cluster.watch();
    await Promise.all(['usage', 'work', 'storage'].map((id) => cluster.collect(id)));
  }, 60_000);
  afterAll(() => cluster.close());

  test('runs commands on a machine as root', async () => {
    const result = await cluster.run(
      { kind: 'machine', id: 'two', name: 'two' },
      'hostname; id -u; echo "$COLOR" >&2; exit 4',
      { env: { COLOR: 'light blue' } },
    );
    expect(result).toEqual({ code: 4, out: 'two\n0\n', err: 'light blue\n' });
  });

  test('runs commands in an app and gives them input', async () => {
    const notes = cluster.item('app', 'tools/notes');
    const input = 'x'.repeat(200_000);
    expect(await cluster.run(notes, 'wc -c', { input })).toMatchObject({ code: 0, out: '200000\n' });
  });

  test('reads and writes files of an app and a machine', async () => {
    const notes = cluster.item('app', 'tools/notes');
    const bytes = Uint8Array.from({ length: 70_000 }, (_, index) => index % 256);
    await cluster.call('files.write', { item: notes, path: '/tmp/it is a file', data: bytes });
    expect(await cluster.call('files.read', { item: notes, path: '/tmp/it is a file' })).toEqual(bytes);
    await expect(cluster.call('files.read', { item: notes, path: '/nowhere' })).rejects.toMatchObject({
      code: 'missing',
    });
    await expect(
      cluster.call('files.write', { item: notes, path: '/nowhere/file', data: bytes }),
    ).rejects.toMatchObject({ code: 'missing' });
    const machine = { kind: 'machine', id: 'three', name: 'three' };
    expect(text(await cluster.call('files.read', { item: machine, path: '/etc/hostname' }))).toBe('three\n');
  });

  test('opens a terminal', async () => {
    const notes = cluster.item('app', 'tools/notes');
    async function* typed() {
      yield 'echo sum $((40 + 2)); stty size; exit\n';
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    const output = (await cluster.stage.call(
      ['terminal', 'open'],
      [{ item: notes, cols: 90, rows: 20 }, typed()],
    )) as AsyncIterable<Uint8Array>;
    let seen = '';
    for await (const part of output) seen += text(part);
    expect(seen).toContain('sum 42');
    expect(seen).toContain('20 90');
  });

  test('follows the logs of an app', async () => {
    const closing = new AbortController();
    const lines: LogLine[] = [];
    for await (const line of cluster.stage.logs('app', 'broken/crashes', { follow: true, lines: 2 }, closing.signal)) {
      lines.push(line);
      break;
    }
    expect(lines[0]).toMatchObject({ text: 'database is missing' });
    expect(lines[0]!.time).toBeGreaterThan(1.7e12);
  });

  test('tells why an app is down', () => {
    const problems = Object.fromEntries(
      ['no-image', 'crashes', 'hungry', 'too-large'].map((id) => [
        id,
        (cluster.item('app', `broken/${id}`) as { problem?: string }).problem,
      ]),
    );
    expect(problems).toMatchObject({
      'no-image': 'Image not found',
      crashes: 'Stopped with code 3',
      hungry: 'Out of memory',
      'too-large': 'Not enough memory on any machine',
    });
  });

  test('stops an app and starts it with the same number of copies', async () => {
    await cluster.stage.act('stop', 'photos/gallery');
    await cluster.collect('usage');
    expect(cluster.item('app', 'photos/gallery')).toMatchObject({ state: 'stopped' });
    await cluster.stage.act('start', 'photos/gallery');
    await cluster.collect('usage');
    expect(cluster.item('app', 'photos/gallery')).toMatchObject({ state: 'running', ready: 2, replicas: 2 });
  });

  test('restarts an app and waits for it', async () => {
    const before = cluster.stage.all('part').find(({ app }) => app === 'web/podinfo')!.id;
    await cluster.stage.act('restart', 'web/podinfo');
    await cluster.collect('usage');
    const after = cluster.stage.all('part').filter(({ app, state }) => app === 'web/podinfo' && state === 'running');
    expect(after).toHaveLength(1);
    expect(after[0]!.id).not.toBe(before);
  });

  test('runs a job and refuses to shrink a volume', async () => {
    await cluster.stage
      .act('run', 'photos/gallery-index')
      .catch((error) => expect(error.message).toMatch(/Stopped with code 1/));
    await expect(cluster.stage.act('expand', 'tools/notes-data', { size: 2 ** 20 })).rejects.toThrow(
      'A volume cannot be made smaller',
    );
  });
});
