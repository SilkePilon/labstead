import { execFile } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import type { StoreField, Task } from '@labstead/protocol';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mainOf } from '../../src/store/around.ts';
import type { StoreEntry } from '../../src/store/format.ts';
import { createStore } from '../../src/store/index.ts';
import { readStore } from '../../src/store/read.ts';
import { partsWith } from '../git/lab.ts';
import { startTest, type TestServer, type Visitor } from '../kit/server.ts';

const run = promisify(execFile);
const { STORE_ENGINE: engine = '', STORE_ADDRESS: address = '', STORE_APPS: only, STORE_LOG: log } = process.env;
const MINUTE = 60_000;
const entries = engine
  ? readStore(resolve(import.meta.dirname, '../../../../store'), (error) => {
      throw error;
    }).filter(({ id }) => !only || only.split(',').includes(id))
  : [];

const docker = async (...args: string[]) =>
  (await run('docker', ['-H', engine, ...args], { timeout: 4 * MINUTE, maxBuffer: 2 ** 24 })).stdout.trim();
const wait = <T>(what: string, check: () => Promise<T | undefined | false>, timeout = 4 * MINUTE) =>
  vi
    .waitUntil(() => check().catch(() => undefined), { timeout, interval: 1500 })
    .catch(() => {
      throw new Error(`${what} took too long`);
    }) as Promise<T>;
const answers = (url: string) =>
  wait(`An answer of ${url}`, async () => {
    const { stdout } = await run('curl', ['-sk', '-m', '8', '-o', '/dev/null', '-w', '%{http_code}', url]);
    return Number(stdout) >= 200 && Number(stdout) < 500 && Number(stdout);
  });
const finished = async (server: TestServer, { id }: Task) => {
  const done = await server.core.tasks.wait(id);
  if (done.state !== 'done') throw new Error(done.fault ?? done.state);
  return done.result as { app?: string };
};

describe.skipIf(!engine)('apps of the store on a real engine', () => {
  let server: TestServer;
  let owner: Visitor;
  let target = '';

  beforeAll(async () => {
    server = await startTest({}, { parts: await partsWith('docker'), modules: [(core) => createStore(core)] });
    owner = await server.owner();
    await owner.call('connections.save', { plugin: 'docker', fields: { address: engine } });
    await vi.waitUntil(() => server.core.items.all('machine').length > 0, { timeout: MINUTE, interval: 500 });
    target = server.core.plugins.providers('installer')[0]!.connection;
  }, 2 * MINUTE);
  afterAll(async () => server?.clean(), MINUTE);

  const containersOf = async (id: string) =>
    (await docker('ps', '-aq', '--filter', `label=com.docker.compose.project=${id}`)).split('\n').filter(Boolean);
  const steady = (id: string) =>
    wait(`The start of ${id}`, async () => {
      const list = JSON.parse(await docker('inspect', ...(await containersOf(id)))) as {
        RestartCount: number;
        State: { Status: string; Health?: { Status: string } };
      }[];
      return (
        list.length > 0 &&
        list.every(({ State }) => State.Status === 'running' && (State.Health?.Status ?? 'healthy') === 'healthy') &&
        list.reduce((sum, { RestartCount }) => sum + RestartCount, 0) + 1
      );
    });
  const answersFor = async (id: string) => {
    const { fields } = await owner.call('store.app', { id, target });
    const values = Object.fromEntries(fields.map((field) => [field.id, field.default ?? '']));
    if ('ask-email' in values) values['ask-email'] = 'alex@home.example';
    if ('ask-eula' in values) values['ask-eula'] = 'TRUE';
    for (const key of ['device-disk', 'device-adapter']) if (key in values) values[key] = '/dev/null';
    return { fields, values: { ...values, data: '/srv/appdata' } as Record<string, string> };
  };
  const webOf = (entry: StoreEntry, fields: StoreField[]) => {
    const { web, network, health } = mainOf(entry);
    const port = network === 'host' ? web : fields.find(({ id }) => id === 'port')?.default;
    return port && `http${entry.https ? 's' : ''}://${address}:${port}${health?.path ?? '/'}`;
  };
  const dataOf = (id: string) =>
    docker('run', '--rm', '-v', '/:/host', 'public.ecr.aws/docker/library/busybox:1.38', 'sh', '-c', id);

  it.concurrent.for(entries)('$id', { timeout: 15 * MINUTE }, async (entry) => {
    const { id } = entry;
    const began = Date.now();
    const seen: Record<string, unknown> = { id, image: mainOf(entry).image };
    try {
      const { fields, values } = await answersFor(id);
      const plan = await owner.call('store.plan', { id, target, values });
      seen.warnings = plan.warnings;
      for (const [key, value] of Object.entries(values))
        if (key.startsWith('secret-')) expect(plan.files.map(({ after }) => after).join('\n')).not.toContain(value);
      const fresh = await answersFor(id);
      Object.assign(fields, fresh.fields);
      Object.assign(values, fresh.values);
      const { app } = await finished(server, await owner.call('store.install', { id, target, values }));
      expect(app).toBeDefined();
      seen.started = Math.round((Date.now() - began) / 1000);
      await steady(id);
      const url = webOf(entry, fields);
      if (url) seen.page = await answers(url);
      const folders = Object.values(entry.services).some(({ data }) => Object.keys(data).length);
      if (folders) {
        seen.files = Number(await dataOf(`find /host/srv/appdata/${id} -type f | wc -l`));
        await dataOf(`for one in /host/srv/appdata/${id}/*; do echo kept > $one/labstead-test; done`);
      }
      const first = await containersOf(id);
      await docker('restart', ...first);
      await steady(id);
      if (url) seen.again = await answers(url);
      if (folders) {
        seen.after = Number(await dataOf(`find /host/srv/appdata/${id} -type f ! -name labstead-test | wc -l`));
        const [all, kept] = (
          await dataOf(
            `ls -d /host/srv/appdata/${id}/* | wc -l; cat /host/srv/appdata/${id}/*/labstead-test | grep -c kept`,
          )
        ).split('\n');
        expect(kept).toBe(all);
      }
      seen.memory = (await docker('stats', '--no-stream', '--format', '{{.MemUsage}}', ...first))
        .split('\n')
        .map((one) => one.split(' ')[0]);
      await finished(server, await owner.call('store.remove', { app: app!, data: true }));
      expect(await containersOf(id)).toEqual([]);
      expect(await dataOf(`ls -d /host/srv/appdata/${id}/* /host/opt/stacks/${id} 2>/dev/null || true`)).toBe('');
      seen.ok = true;
    } catch (error) {
      seen.fault = error instanceof Error ? error.message.slice(0, 700) : String(error);
      const logs = await Promise.all(
        (await containersOf(id)).map((one) => docker('logs', '--tail', '6', one).catch(() => '')),
      );
      seen.logs = logs.join(' | ').slice(-500);
      throw error;
    } finally {
      const left = await containersOf(id);
      if (left.length) await docker('rm', '-fv', ...left);
      await dataOf(`rm -rf /host/srv/appdata/${id} /host/opt/stacks/${id}`);
      await docker('network', 'rm', `${id}_default`).catch(() => {});
      if (log)
        appendFileSync(log, `${JSON.stringify({ ...seen, seconds: Math.round((Date.now() - began) / 1000) })}\n`);
    }
  });
});
