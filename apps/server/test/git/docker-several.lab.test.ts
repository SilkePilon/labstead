import type { app, part } from '@labstead/sdk';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startTest, type TestServer } from '../kit/server.ts';
import { inHost, lab, partsWith, wanted } from './lab.ts';

const MIB = 1024 ** 2;
const name = `git-several-${Date.now().toString(36)}`;
const folder = `/opt/stacks/${name}`;
const service = (word: string) => `  ${word}:
    image: public.ecr.aws/docker/library/busybox:1.38
    container_name: ${name}-${word}
    command: sleep infinity
    stop_grace_period: 1s
    mem_limit: 32m # ${word}
`;
const compose = `services:\n${service('server')}${service('worker')}`;
const onHost = (script: string) => inHost('labstead-docker', script);

describe.skipIf(!wanted)('two services of one compose file', () => {
  let server: TestServer;
  const parts = () => server.core.items.all<typeof part>('part').filter((one) => one.name.includes(name));
  const limits = async () =>
    (await onHost(`docker inspect -f '{{.HostConfig.Memory}}' ${name}-server ${name}-worker`))
      .trim()
      .split('\n')
      .map((bytes) => Number(bytes) / MIB);
  const file = () => onHost(`cat ${folder}/compose.yaml`);

  beforeAll(async () => {
    const text = Buffer.from(compose).toString('base64');
    const [built] = await Promise.all([
      partsWith('docker'),
      onHost(`mkdir -p ${folder} && cd ${folder} && echo ${text} | base64 -d > compose.yaml && docker compose up -d`),
    ]);
    server = await startTest({}, { parts: built });
    const owner = await server.owner();
    await owner.call('connections.save', { plugin: 'docker', fields: { address: lab.docker.api.tcp } });
    await vi.waitUntil(() => parts().length === 2, { timeout: 60_000, interval: 300 });
  }, 120_000);
  afterAll(async () => {
    await server?.clean();
    await onHost(`cd ${folder} && docker compose down -t 1; rm -rf ${folder}`);
  }, 60_000);

  it('change in one order and go back together', async () => {
    const me = server.core.access.system('updates');
    const edits = parts().map(({ id }) => ({ kind: 'part' as const, id, change: { memory: 48 * MIB } }));
    const record = await server.core.changes.run({ title: 'Both', type: 'settings', edits }, { me });
    expect(record).toMatchObject({ state: 'done', way: 'direct' });
    expect(await limits()).toEqual([48, 48]);
    expect(await file()).toBe(compose.replaceAll('32m', '48m'));
    await server.core.changes.undo(record.id, { me });
    expect(await limits()).toEqual([32, 32]);
    expect(await file()).toBe(compose);
    expect(server.core.items.one<typeof app>('app', record.apps[0]!)?.state).toBe('running');
  }, 200_000);
});
