import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { realClock } from '../../src/updates/clock.ts';
import { createGate, Refused } from '../../src/updates/registry/gate.ts';
import { createInspect } from '../../src/updates/registry/inspect.ts';
import { createOci } from '../../src/updates/registry/oci.ts';
import { parseRef } from '../../src/updates/registry/ref.ts';
import { fast } from './tools.ts';

const docker = (...args: string[]) =>
  execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const image = 'registry:3.1.5';
const usable = () => {
  try {
    docker('image', 'inspect', image);
    return true;
  } catch {
    return false;
  }
};
const hash = '$2y$05$ijK1tsL8dJ4j3t3sAsJbSuDND9FEMY80pgCQC0mLhvrPbs8DWCE/2';
const name = `labstead-updates-registry-${process.pid}`;
const sha = (text: string) => `sha256:${createHash('sha256').update(text).digest('hex')}`;
const index = 'application/vnd.oci.image.index.v1+json';
const manifest = 'application/vnd.oci.image.manifest.v1+json';

describe.skipIf(!usable())('a real registry', () => {
  let host = '';
  const basic = { authorization: `Basic ${Buffer.from('alex:secret').toString('base64')}` };
  const put = async (path: string, body: string, type: string) => {
    const answer = await fetch(`http://${host}/v2/${path}`, {
      method: 'PUT',
      body,
      headers: { 'content-type': type, ...basic },
    });
    if (!answer.ok) throw new Error(`${answer.status} ${await answer.text()}`);
  };
  const blob = async (repo: string, text: string) => {
    const start = await fetch(`http://${host}/v2/${repo}/blobs/uploads/`, { method: 'POST', headers: basic });
    const target = new URL(start.headers.get('location')!, `http://${host}`);
    target.searchParams.set('digest', sha(text));
    const done = await fetch(target, {
      method: 'PUT',
      body: text,
      headers: { 'content-type': 'application/octet-stream', ...basic },
    });
    if (!done.ok) throw new Error(`${done.status}`);
    return { digest: sha(text), size: text.length };
  };
  const push = async (repo: string, tag: string) => {
    const layer = await blob(repo, `layer of ${tag}`);
    const manifests = [];
    for (const architecture of ['amd64', 'arm64']) {
      const config = await blob(
        repo,
        JSON.stringify({
          architecture,
          os: 'linux',
          created: '2026-12-20T10:00:00Z',
          config: { Env: ['PATH=/bin', `TAG=${tag}`], Labels: { 'org.opencontainers.image.version': tag } },
          rootfs: { type: 'layers', diff_ids: [] },
        }),
      );
      const body = JSON.stringify({
        schemaVersion: 2,
        mediaType: manifest,
        config: { mediaType: 'application/vnd.oci.image.config.v1+json', ...config },
        layers: [{ mediaType: 'application/vnd.oci.image.layer.v1.tar', ...layer }],
      });
      await put(`${repo}/manifests/${sha(body)}`, body, manifest);
      manifests.push({
        mediaType: manifest,
        digest: sha(body),
        size: body.length,
        platform: { architecture, os: 'linux' },
      });
    }
    await put(`${repo}/manifests/${tag}`, JSON.stringify({ schemaVersion: 2, mediaType: index, manifests }), index);
  };

  beforeAll(async () => {
    docker(
      ...['run', '-d', '--rm', '--name', name, '-p', '127.0.0.1::5000', '--memory', '128m'],
      ...[
        '-e',
        'REGISTRY_AUTH=htpasswd',
        '-e',
        'REGISTRY_AUTH_HTPASSWD_REALM=home',
        '-e',
        'REGISTRY_AUTH_HTPASSWD_PATH=/tmp/users',
      ],
      ...['-e', 'OTEL_TRACES_EXPORTER=none', '--entrypoint', 'sh', image],
      ...['-c', `echo 'alex:${hash}' > /tmp/users; exec registry serve /etc/distribution/config.yml`],
    );
    host = docker('port', name, '5000/tcp').split('\n')[0]!;
    const until = Date.now() + 20_000;
    while (Date.now() < until && (await fetch(`http://${host}/v2/`).catch(() => undefined))?.status !== 401)
      await new Promise((done) => setTimeout(done, 100));
  }, 30_000);
  afterAll(() => {
    try {
      docker('rm', '-f', name);
    } catch {
      return;
    }
  });

  const client = (password?: string, plain = true) => {
    const gate = createGate({ pace: fast });
    const oci = createOci(gate, () => (password ? { user: 'alex', password, plain } : undefined), realClock);
    return { oci, inspect: createInspect(oci, () => true) };
  };

  test('reads tags page by page, digests and details with a login', async () => {
    for (const tag of ['1.0.0', '1.1.0', 'latest']) await push('team/app', tag);
    const { oci, inspect } = client('secret');
    const ref = parseRef(`${host}/team/app:1.0.0`)!;
    expect((await oci.tags(ref)).tags).toEqual(['1.0.0', '1.1.0', 'latest']);
    const info = await inspect(ref, '1.1.0', { arch: 'arm64', deep: true });
    expect(info.digest).toBe(await oci.digest(ref, '1.1.0'));
    expect(info).toMatchObject({
      releasedAt: Date.UTC(2026, 11, 20, 10),
      env: ['PATH', 'TAG'],
      labels: { 'org.opencontainers.image.version': '1.1.0' },
    });
    expect(info.builds.map(({ arch }) => arch)).toEqual(['amd64', 'arm64']);
    expect(info.builds[1]!.size).toBeGreaterThan(0);
    expect(await oci.digest(ref, '9.9.9')).toBeNull();
  });
  test('says that it needs a login', async () => {
    const ref = parseRef(`${host}/team/app`)!;
    await expect(client().oci.tags(ref)).rejects.toBeInstanceOf(Refused);
    await expect(client('secret', false).oci.tags(ref)).rejects.toMatchObject({ status: 401 });
    await expect(client('wrong').oci.tags(ref)).rejects.toMatchObject({ status: 401 });
  });
});
