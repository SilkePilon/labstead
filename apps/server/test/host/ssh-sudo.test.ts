import { markSecret } from '@labstead/sdk/runtime';
import { describe, expect, test } from 'vitest';
import { login, people, reach, withContainer } from './container.ts';
import { wanted } from './lab.ts';
import { useHost } from './setup.ts';

const file = `FROM public.ecr.aws/docker/library/alpine:3.25
RUN apk add -q openssh-server sudo && ssh-keygen -A && echo 'alex ALL=(ALL) ALL' > /etc/sudoers.d/alex
RUN sed -i 's/^AllowTcpForwarding.*/AllowTcpForwarding yes/' /etc/ssh/sshd_config
${people}
CMD ["/usr/sbin/sshd", "-De"]`;

describe.runIf(wanted)('SSH with sudo and a password', () => {
  test('asks for the password once and goes through a jump host', async () => {
    await withContainer('sudo', file, '22', async (port) => {
      const { call } = await reach(port);
      expect(await call('ssh.run', ['id -u; cat; echo bad >&2; exit 5', { root: true, input: 'typed' }])).toEqual({
        code: 5,
        out: '0\ntyped',
        err: 'bad\n',
      });
      const marker = markSecret('password');
      expect(await call('ssh.run', [`printf %s ${marker} | wc -c; echo '${marker}'`, {}])).toMatchObject({
        out: `${login.password.length}\n${marker}\n`,
      });
      const wrong = await reach(port, { id: 'two', fields: { ...login, rootPassword: 'wrong' } });
      await expect(wrong.call('ssh.run', ['id', { root: true }])).rejects.toMatchObject({ code: 'login' });
      const jump = useHost({
        link: { via: 'ssh', address: '127.0.0.1:22', fields: { ...login, jump: `127.0.0.1:${port}` } },
      });
      expect(await jump.call('ssh.run', ['echo $SSH_CONNECTION', {}])).toMatchObject({
        code: 0,
        out: expect.stringMatching(/^127\.0\.0\.1 \d+ 127\.0\.0\.1 22/),
      });
    });
  }, 50_000);
});
