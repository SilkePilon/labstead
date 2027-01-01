import { expect, test } from 'vitest';
import { byId, open } from './open.ts';

test('logs can be followed', async () => {
  await using plugin = await open('cluster');
  await plugin.collect();
  const seen: string[] = [];
  const stop = new AbortController();
  let restarting: Promise<unknown> | undefined;
  for await (const { text } of plugin.stage.logs('app', 'mealie', { lines: 5, follow: true }, stop.signal)) {
    seen.push(text);
    if (seen.length === 5) restarting = plugin.act('restart', 'app:mealie');
    if (text === 'Mealie is ready on port 9000') break;
  }
  await restarting;
  expect(seen.slice(5)).toContain('Received SIGTERM, shutting down');
});

test('the shell knows a few commands', async () => {
  await using plugin = await open('home');
  const mini = byId((await plugin.collect()).machine!, 'mini');
  const run = async (command: string) => {
    const parts: Record<string, unknown>[] = [];
    for await (const part of await plugin.call('runner.run', { item: mini, command, options: {} })) parts.push(part);
    return Object.assign({}, ...parts) as { out?: string; err?: string; code: number };
  };
  expect((await run('docker ps')).out).toContain('jellyfin/jellyfin');
  expect((await run('cat /etc/os-release')).out).toContain('ID=debian');
  expect(await run('cd /opt/stacks && ls')).toMatchObject({ code: 0, out: expect.stringContaining('immich') });
  expect(await run('rm -rf /')).toMatchObject({ code: 127, err: expect.stringContaining('command not found') });
});

test('the terminal echoes, answers and closes', async () => {
  await using plugin = await open('cluster');
  const north = byId((await plugin.collect()).machine!, 'north');
  async function* keys() {
    yield 'hostnamex\u007f\r';
    yield 'kubectl get nodes\r';
    yield 'exit\r';
  }
  const output = (await plugin.call(
    'terminal.open',
    { item: north, cols: 80, rows: 24 },
    keys(),
  )) as AsyncIterable<Uint8Array>;
  let text = '';
  for await (const part of output) text += new TextDecoder().decode(part);
  expect(text).toContain('alex@north:~$ ');
  expect(text).toContain('\r\nnorth\r\n');
  expect(text).toMatch(/pi-1\s+Ready/);
  expect(text).toContain('logout');
});

test('history covers 90 days', async () => {
  await using plugin = await open('home');
  const mini = byId((await plugin.collect()).machine!, 'mini');
  const to = Date.now();
  const points = await plugin.call('history.read', {
    item: mini,
    field: 'cpu',
    from: to - 90 * 86_400_000,
    to,
    step: 3_600_000,
  });
  expect(points.length).toBe(2161);
  expect(points.every(([time, value]: [number, number]) => time <= to && value >= 0 && value <= 100)).toBe(true);
  expect(await plugin.call('history.read', { item: mini, field: 'unknown', from: to - 1000, to, step: 1000 })).toEqual(
    [],
  );
});
