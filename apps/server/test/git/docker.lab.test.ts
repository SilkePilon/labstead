import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startTest, type TestServer, type Visitor } from '../kit/server.ts';
import { base64, forgejo, inHost, lab, partsWith, wanted } from './lab.ts';

const MIB = 1024 ** 2;
const name = `git-test-${Date.now().toString(36)}`;
const folder = `/opt/stacks/${name}`;
const compose = `# Small test stack
services:
  web:
    image: public.ecr.aws/docker/library/busybox:1.38
    container_name: ${name}
    command: sleep infinity
    stop_grace_period: 1s
    restart: unless-stopped
    mem_limit: 64m # enough
    environment:
      MODE: one
      ADMIN_TOKEN: demo-token
`;
const onHost = async (script: string) => (await inHost('labstead-docker', script)).trim();

describe.skipIf(!wanted)('changes of a compose stack in the mock homelab', () => {
  let server: TestServer;
  let owner: Visitor;
  let app = '';
  const repo = () => `${lab.git.username}/${name}`;
  const limit = async () => Number(await onHost(`docker inspect -f '{{.HostConfig.Memory}}' ${name}`)) / MIB;
  const file = async () => `${await onHost(`cat ${folder}/compose.yaml`)}\n`;
  const finished = async (task: { id: string }) => {
    const done = await server.core.tasks.wait(task.id);
    expect(done.fault).toBeUndefined();
    expect(done.state).toBe('done');
    return done;
  };
  const change = async (memory: number) =>
    finished(await owner.call('apps.apply', { id: app, change: { memory: memory * MIB } }));

  beforeAll(async () => {
    await forgejo('POST', '/user/repos', { name, default_branch: 'main' });
    await forgejo('POST', `/repos/${repo()}/contents`, {
      branch: 'main',
      message: 'feat: test stack',
      files: [{ operation: 'create', path: 'compose.yaml', content: base64(compose) }],
    });
    await onHost(
      `git clone -q ${lab.git.networkUrl}/${repo()}.git ${folder} && cd ${folder} && docker compose up -d --quiet-pull`,
    );
    server = await startTest({}, { parts: await partsWith('docker', 'forgejo') });
    owner = await server.owner();
    await owner.call('connections.save', { plugin: 'docker', fields: { address: lab.docker.api.tcp } });
    await owner.call('connections.save', { plugin: 'forgejo', fields: { address: lab.git.url, token: lab.git.token } });
    const found = () =>
      (server.core.items.all('app') as { id: string; name: string; space?: string }[]).find(
        (one) => one.space === name || one.name.toLowerCase() === name,
      )?.id;
    await vi.waitUntil(found, { timeout: 60_000, interval: 500 });
    app = found()!;
  }, 180_000);
  afterAll(async () => {
    await server?.clean();
    await onHost(`cd ${folder} && docker compose down -t 1; rm -rf ${folder}`).catch(() => {});
    await forgejo('DELETE', `/repos/${repo()}`).catch(() => {});
  }, 120_000);

  it('saves directly', async () => {
    expect(await owner.call('apps.setup', { id: app })).toMatchObject({ way: 'direct', setup: { memory: 64 * MIB } });
    await change(80);
    expect(await limit()).toBe(80);
    expect(await file()).toBe(compose.replace('64m', '80m'));
    const [last] = await owner.call('apps.changes', { id: app, days: 30 });
    expect(last).toMatchObject({ what: 'Memory', from: '64 MiB', to: '80 MiB', who: 'Alex' });
    await finished(await owner.call('apps.undo', { id: app, change: last!.id }));
    expect(await file()).toBe(compose);
    expect(await limit()).toBe(64);
  }, 120_000);

  it('goes through a pull request and pulls on the host', async () => {
    await owner.call('settings.save', { save: 'pull' });
    expect(await owner.call('apps.setup', { id: app })).toMatchObject({ way: 'pull' });
    const { result } = await change(96);
    expect(result).toMatchObject({ state: 'open', pull: { id: '1' } });
    expect(await limit()).toBe(64);
    const { pending } = await owner.call('apps.setup', { id: app });
    await finished(await owner.call('apps.merge', { id: app, change: pending!.id }));
    expect(await limit()).toBe(96);
    expect(await file()).toBe(compose.replace('64m', '96m'));
    expect(await onHost(`cd ${folder} && git status --porcelain && git log --oneline | wc -l`)).toBe('3');
  }, 180_000);

  it('commits a whole edited file', async () => {
    await owner.call('settings.save', { save: 'commit' });
    const [one] = await owner.call('apps.files', { id: app });
    const text = one!.text.replace('MODE: one', 'MODE: two');
    const plan = await owner.call('apps.plan', {
      id: app,
      files: [{ path: one!.path, version: one!.version, text: text.replace('services:', 'service:') }],
    });
    expect(plan.faults.length).toBeGreaterThan(0);
    await finished(
      await owner.call('apps.apply', { id: app, files: [{ path: one!.path, version: one!.version, text }] }),
    );
    expect(await onHost(`docker exec ${name} printenv MODE`)).toBe('two');
    const changes = await owner.call('apps.changes', { id: app, days: 30 });
    expect(changes[0]).toMatchObject({ what: 'MODE', to: 'Edited', link: expect.stringContaining('/commit/') });
    await finished(await owner.call('apps.undo', { id: app, change: changes[0]!.id }));
    expect(await onHost(`docker exec ${name} printenv MODE`)).toBe('one');
  }, 180_000);
});
