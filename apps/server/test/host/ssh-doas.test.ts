import { describe, expect, test } from 'vitest';
import { people, reach, withContainer } from './container.ts';
import { wanted } from './lab.ts';
import { text } from './setup.ts';

const file = `FROM public.ecr.aws/docker/library/alpine:3.25
RUN apk add -q dropbear doas && mkdir -p /etc/dropbear && echo 'permit alex' > /etc/doas.conf
${people}
CMD ["dropbear", "-RFE"]`;

describe.runIf(wanted)('SSH with doas and without sftp', () => {
  test('asks for the password and still reads and writes files', async () => {
    await withContainer('doas', file, '22', async (port) => {
      const { call } = await reach(port);
      expect(await call('ssh.run', ['id -u; echo more; exit 3', { root: true }])).toEqual({
        code: 3,
        out: '0\nmore\n',
        err: '',
      });
      await call('ssh.write', ["~/it's.txt", 'hello']);
      expect(text([(await call('ssh.read', ["~/it's.txt"])) as Uint8Array])).toBe('hello');
      await expect(call('ssh.read', ['/nothing'])).rejects.toMatchObject({ code: 'missing' });
      await expect(call('ssh.read', ['/etc/shadow'])).rejects.toMatchObject({ code: 'denied' });
    });
  }, 50_000);
});
