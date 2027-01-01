import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { dockerBase } from '../../src/host/docker/base.ts';
import { insideCluster } from '../../src/host/kubernetes/base.ts';
import { readKubeconfig } from '../../src/host/kubernetes/kubeconfig.ts';
import { isLocalAddress, isLocalHost, readAddress } from '../../src/host/net/addresses.ts';
import { Places } from '../../src/host/net/places.ts';
import { readLogin } from '../../src/host/ssh/login.ts';
import type { Link } from '../../src/host/types.ts';
import { later, serve, useHost } from './setup.ts';

describe('addresses', () => {
  test('reads what people type', () => {
    expect(readAddress('nas:5000')).toMatchObject({ host: 'nas', port: 5000, scheme: '' });
    expect(readAddress('192.0.2.7')).toMatchObject({ host: '192.0.2.7', port: undefined });
    expect(readAddress('ssh://alex@NAS')).toMatchObject({ host: 'nas', user: 'alex' });
    expect(readAddress('fd00::1')).toMatchObject({ host: 'fd00::1', port: undefined });
    expect(readAddress('[fd00::1]:81')).toMatchObject({ host: 'fd00::1', port: 81 });
    expect(readAddress('https://a.example/x')).toMatchObject({ port: 443, path: '/x' });
    expect(readAddress('http://')).toBeUndefined();
  });

  test('knows what is inside the home network', () => {
    for (const inside of [
      '10.0.0.1',
      '192.168.1.1',
      '100.100.1.1',
      '169.254.169.254',
      '::1',
      'fe80::1%eth0',
      '::ffff:10.0.0.1',
      '0.0.0.0',
      '224.0.0.251',
    ])
      expect(isLocalAddress(inside), inside).toBe(true);
    for (const outside of ['1.1.1.1', '172.32.0.1', '2606:4700::1111', '::ffff:1.1.1.1'])
      expect(isLocalAddress(outside), outside).toBe(false);
    expect(['nas', 'nas.local', 'a.home.arpa', 'example.com'].map(isLocalHost)).toEqual([true, true, true, false]);
  });

  test('follows the list of a plugin', () => {
    const places = new Places(
      'http://nas:80/x',
      ['api.example.com', '*.example.org', 'files.example.com:8443', '{server}', '{server}:99', 'local:9'],
      { server: 'https://play.example.net:444' },
    );
    const ok = (host: string, port: number) => {
      try {
        return places.find(host, port).anywhere;
      } catch {
        return 'no';
      }
    };
    expect([ok('nas', 80), ok('nas', 81), ok('API.example.com', 443), ok('api.example.com', 22)]).toEqual([
      true,
      'no',
      false,
      'no',
    ]);
    expect([ok('a.example.org', 443), ok('example.org', 443), ok('badexample.org', 443)]).toEqual([false, 'no', 'no']);
    expect([ok('files.example.com', 8443), ok('files.example.com', 443)]).toEqual([false, 'no']);
    expect([ok('play.example.net', 444), ok('play.example.net', 99), ok('play.example.net', 80)]).toEqual([
      true,
      true,
      'no',
    ]);
    expect([ok('192.168.1.255', 9), ok('192.168.1.255', 10), ok('1.1.1.1', 9)]).toEqual([true, 'no', 'no']);
  });
});

test('a redirect from https to http loses the key', async () => {
  const seen: (string | undefined)[] = [];
  const { address, port } = await serve((request, response) => {
    seen.push(request.headers['x-key'] as string | undefined);
    if (request.url === '/go') response.writeHead(302, { location: `http://localhost:${port}/end` }).end();
    else response.end('end');
  });
  const { get } = useHost({ link: { address, headers: { 'x-key': 'a' } }, reach: [`localhost:${port}`] });
  expect(await get('/go')).toBe('end');
  expect(seen).toEqual(['a', undefined]);
});

describe('logins', () => {
  const link = (given: Partial<Link>): Link => ({ id: 'one', via: 'ssh', fields: {}, ...given });

  test('SSH next to another way, on its own, and for Docker', () => {
    expect(readLogin(link({ via: 'http', address: 'https://pve:8006', fields: { sshKey: 'abc' } }))).toMatchObject({
      host: 'pve',
      port: 22,
      user: 'root',
      key: 'abc\n',
    });
    expect(
      readLogin(
        link({ via: 'http', address: 'https://pve:8006', fields: { sshAddress: 'alex@node:23', sshPassword: 'p' } }),
      ),
    ).toMatchObject({ host: 'node', port: 23, user: 'alex', rootPassword: 'p' });
    expect(
      readLogin(link({ address: 'alex@mini', fields: { password: 'p', jump: 'bob@gate:2200, other' } })).jumps,
    ).toEqual([
      { host: 'gate', port: 2200, user: 'bob' },
      { host: 'other', port: 22, user: 'alex' },
    ]);
    expect(() => readLogin(link({ via: 'http', address: 'https://pve:8006' }))).toThrow(
      'SSH needs a password or a key',
    );
    expect(() => readLogin(link({ via: 'docker', address: 'ssh://a@b', fields: { key: 'tls' } }))).toThrow('SSH needs');
  });

  test('Docker addresses', () => {
    const at = (address: string, fields = {}) =>
      dockerBase(link({ via: 'docker', address, fields }), () => undefined as never);
    expect(at('tcp://mini:2375').url.href).toBe('http://mini:2375/');
    expect(at('mini').url.href).toBe('http://mini:2375/');
    expect(at('tcp://mini:2376').url.href).toBe('https://mini:2376/');
    expect(at('tcp://mini', { cert: 'a', key: 'b' }).url.href).toBe('https://mini:2376/');
    expect(at('/run/podman/podman.sock').dial).toBeDefined();
  });

  test('explains a kubeconfig that cannot work here', async () => {
    const config = (user: object, cluster: object = {}) =>
      JSON.stringify({
        clusters: [{ name: 'a', cluster: { server: 'https://k:6443', ...cluster } }],
        users: [{ name: 'u', user }],
        contexts: [{ name: 'c', context: { cluster: 'a', user: 'u' } }],
      });
    expect((await readKubeconfig(config({ token: 't' }))).url.href).toBe('https://k:6443/');
    await expect(readKubeconfig(config({ token: 't' }), 'other')).rejects.toThrow('no context other');
    await expect(readKubeconfig(config({ exec: { command: 'aws' } }))).rejects.toThrow('runs the program aws');
    await expect(readKubeconfig(config({ 'client-certificate': '/a' }))).rejects.toThrow('--flatten');
    await expect(readKubeconfig('hello')).rejects.toMatchObject({ code: 'input' });
  });

  test('outside of a cluster, with the file that was named', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'labstead-host-'));
    later(() => rmSync(folder, { recursive: true }));
    const file = join(folder, 'kubeconfig');
    vi.stubEnv('LABSTEAD_KUBECONFIG', file);
    later(() => vi.unstubAllEnvs());
    await expect(insideCluster()).rejects.toThrow(`The file ${file} cannot be read`);
    writeFileSync(
      file,
      JSON.stringify({
        'current-context': 'c',
        clusters: [{ name: 'a', cluster: { server: 'https://k:6443' } }],
        users: [{ name: 'u', user: { token: 't' } }],
        contexts: [{ name: 'c', context: { cluster: 'a', user: 'u' } }],
      }),
    );
    expect((await insideCluster()).url.href).toBe('https://k:6443/');
  });

  test('inside a cluster, with a token that is renewed', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'labstead-host-'));
    later(() => rmSync(folder, { recursive: true }));
    vi.stubEnv('KUBERNETES_SERVICE_HOST', 'fd00::1').stubEnv('KUBERNETES_SERVICE_PORT', '6443');
    later(() => vi.unstubAllEnvs());
    await expect(insideCluster(folder)).rejects.toMatchObject({ code: 'missing' });
    writeFileSync(join(folder, 'ca.crt'), 'ca');
    writeFileSync(join(folder, 'token'), 'first\n');
    const base = await insideCluster(folder, 20);
    expect(base.url.href).toBe('https://[fd00::1]:6443/');
    expect(await base.headers!()).toEqual({ authorization: 'Bearer first' });
    writeFileSync(join(folder, 'token'), 'second');
    await new Promise((go) => setTimeout(go, 30));
    expect(await base.headers!()).toEqual({ authorization: 'Bearer second' });
  });
});
