import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { Way } from '../../src/host/index.ts';
import { lab, wanted } from './lab.ts';
import { serve, Typing, text, useHost } from './setup.ts';

const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const name = `labstead-host-tunnel-${process.pid}`;
const engine = 'labstead-docker';

test('says what to do when Docker on another machine has no SSH', async () => {
  const { address } = await serve((_, response) => {
    const containers = [{ Names: ['/Films'], NetworkSettings: { Networks: { media: { IPAddress: '172.20.0.5' } } } }];
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(containers));
  });
  const way: Way = { link: { id: 'nas', via: 'docker', address, fields: {} }, name: 'NAS', home: true };
  const { get } = useHost({ link: { address: 'http://films:8096', typed: true }, ways: () => [way] });
  await expect(get('/')).rejects.toMatchObject({
    code: 'name',
    message: expect.stringMatching(/only works inside Docker on its own machine: publish the port/),
  });
}, 20_000);

describe.runIf(wanted)('Apps in Docker on another machine, over SSH', () => {
  const folder = mkdtempSync(join(tmpdir(), 'labstead-tunnel-'));
  const key = join(folder, 'key');
  let host = '';

  beforeAll(async () => {
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', key]);
    const file = `FROM public.ecr.aws/docker/library/alpine:3.25
RUN apk add -q openssh-server socat && printf '#!/bin/sh\\nexec socat - UNIX-CONNECT:/var/run/lab/docker.sock\\n' > /usr/bin/docker && chmod +x /usr/bin/docker
RUN ssh-keygen -A && mkdir -p /root/.ssh && echo root:$(head -c 18 /dev/urandom | base64) | chpasswd
RUN echo '${readFileSync(`${key}.pub`, 'utf8').trim()}' > /root/.ssh/authorized_keys
CMD /usr/sbin/sshd -p 2222 -o AllowTcpForwarding=yes && exec /usr/sbin/sshd -D -p 2223 -o AllowTcpForwarding=no`;
    execFileSync('docker', ['build', '-q', '-t', name, '-'], { input: file });
    const socket = `${dirname(lab.docker.api.socket)}:/var/run/lab:ro`;
    docker('run', '-d', '--name', name, '--network', `container:${engine}`, '-v', socket, name);
    host = docker('inspect', engine, '--format', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}');
  }, 50_000);
  afterAll(() => {
    rmSync(folder, { recursive: true });
    docker('rm', '-f', name);
    docker('rmi', name);
  });

  const way = (port: number): Way => ({
    ...{ name: 'Mini', home: true },
    link: {
      ...{ id: `mini-${port}`, via: 'docker', address: `ssh://root@${host}:${port}/var/run/lab/docker.sock` },
      fields: { sshKey: readFileSync(key, 'utf8') },
    },
  });
  const ask = async (port: number) => {
    const { call } = useHost({ link: { address: 'links-cache:6379', typed: true }, ways: () => [way(port)] });
    const typing = new Typing();
    const output = (await call('tcp', ['links-cache:6379', {}, typing])) as AsyncIterable<Uint8Array>;
    typing.type('PING\r\n');
    for await (const chunk of output) return text([chunk]);
    return '';
  };

  test('reaches a container without a published port', async () => {
    expect(await ask(2222)).toMatch(/^(\+PONG|-NOAUTH)/);
  }, 20_000);
  test('says so when the SSH server does not allow it', async () => {
    await expect(ask(2223)).rejects.toThrow(/allow TCP forwarding in its SSH server/);
  }, 20_000);
});
