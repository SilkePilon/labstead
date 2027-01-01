import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:tls';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startContainer } from './container.ts';
import { lab, wanted } from './lab.ts';
import { later, useHost } from './setup.ts';

const folder = mkdtempSync(join(tmpdir(), 'labstead-host-'));
const read = (name: string) => readFileSync(join(folder, name), 'utf8');
const openssl = (...args: string[]) => execFileSync('openssl', args, { cwd: folder, stdio: 'ignore' });

const file = `FROM public.ecr.aws/docker/library/alpine:3.25
RUN apk add -q openssh-server docker-cli && ssh-keygen -A && mkdir -p /root/.ssh
CMD /usr/sbin/sshd -p 2222 -o AllowStreamLocalForwarding=no && exec /usr/sbin/sshd -De`;

describe.runIf(wanted)('Docker on another machine', () => {
  let machine: Awaited<ReturnType<typeof startContainer>>;
  let noForward = 0;

  beforeAll(async () => {
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', join(folder, 'id')]);
    machine = await startContainer('dockerssh', file, '22', [
      '-p',
      '127.0.0.1::2222',
      '--security-opt',
      'label=disable',
      '-v',
      `${lab.docker.api.socket}:/var/run/docker.sock`,
    ]);
    noForward = await machine.mapped('2222');
    await machine.exec(
      'cat > /root/.ssh/authorized_keys; until nc -z 127.0.0.1 22 && nc -z 127.0.0.1 2222; do sleep 0.1; done',
      read('id.pub'),
    );
  }, 50_000);
  afterAll(async () => {
    rmSync(folder, { recursive: true });
    await machine?.stop();
  });

  const over = (port: number, path = '') =>
    useHost({
      link: { via: 'docker', address: `ssh://root@127.0.0.1:${port}${path}`, fields: { sshKey: read('id') } },
    });

  test('over SSH with a forwarded socket', async () => {
    for (const path of ['', '/var/run/docker.sock']) {
      const { get } = over(machine.port, path);
      expect((await get('/info')).Name).toBeDefined();
      const many = await Promise.all(Array.from({ length: 20 }, () => get('/version')));
      expect(many.every(({ ApiVersion }) => ApiVersion)).toBe(true);
    }
    await expect(over(machine.port, '/nothing.sock').get('/info')).rejects.toMatchObject({ code: 'connect' });
  }, 30_000);

  test('over SSH with the docker command when forwarding is off', async () => {
    const { get } = over(noForward);
    expect((await Promise.all([get('/version'), get('/version')])).length).toBe(2);
  }, 30_000);

  test('over TLS with a client certificate', async () => {
    const request = (name: string, ...more: string[]) => {
      openssl(
        'req',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-subj',
        `/CN=${name}`,
        '-keyout',
        `${name}.key`,
        '-out',
        `${name}.csr`,
      );
      openssl(
        'x509',
        '-req',
        '-in',
        `${name}.csr`,
        '-CA',
        'ca.crt',
        '-CAkey',
        'ca.key',
        '-CAcreateserial',
        '-days',
        '2',
        '-out',
        `${name}.crt`,
        ...more,
      );
    };
    openssl(
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-subj',
      '/CN=ca',
      '-days',
      '2',
      '-keyout',
      'ca.key',
      '-out',
      'ca.crt',
    );
    execFileSync('sh', ['-c', 'echo subjectAltName=IP:127.0.0.1 > san'], { cwd: folder });
    request('server', '-extfile', 'san');
    request('client');
    const server = createServer(
      {
        key: read('server.key'),
        cert: read('server.crt'),
        ca: read('ca.crt'),
        requestCert: true,
        rejectUnauthorized: true,
      },
      (socket) => {
        const docker = connect(lab.docker.api.socket);
        socket.pipe(docker).pipe(socket);
        socket.on('error', () => docker.destroy());
      },
    );
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
    later(() => server.close());
    const address = `tcp://127.0.0.1:${(server.address() as { port: number }).port}`;
    const fields = { ca: read('ca.crt'), cert: read('client.crt'), key: read('client.key') };
    expect((await useHost({ link: { via: 'docker', address, fields } }).get('/version')).ApiVersion).toBeDefined();
    await expect(
      useHost({ link: { via: 'docker', address, fields: { ca: fields.ca } } }).get('/version'),
    ).rejects.toMatchObject({ code: expect.stringMatching(/certificate|connect/) });
    await expect(
      useHost({ link: { via: 'docker', address, fields: { ...fields, ca: read('client.crt') } } }).get('/version'),
    ).rejects.toMatchObject({ code: 'certificate' });
  }, 30_000);
});
