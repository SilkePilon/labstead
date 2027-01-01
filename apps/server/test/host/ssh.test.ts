import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { people, reach, startContainer } from './container.ts';
import { wanted } from './lab.ts';
import { MemoryTrust, Typing, take, text, useHost } from './setup.ts';

const folder = mkdtempSync(join(tmpdir(), 'labstead-host-'));
const keyFile = join(folder, 'key');
const passphrase = 'open sesame';

describe.runIf(wanted)('SSH with a key', () => {
  let machine: Awaited<ReturnType<typeof startContainer>>;
  let fields: Record<string, string>;
  const link = (more: object = {}) => ({
    via: 'ssh' as const,
    address: `ssh://alex@127.0.0.1:${machine.port}`,
    fields,
    ...more,
  });

  beforeAll(async () => {
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', passphrase, '-f', keyFile]);
    fields = { key: readFileSync(keyFile, 'utf8'), passphrase };
    machine = await startContainer(
      'ssh',
      `FROM public.ecr.aws/docker/library/alpine:3.25
RUN apk add -q openssh-server openssh-sftp-server && ssh-keygen -A
${people}
CMD ["/usr/sbin/sshd", "-De", "-o", "StrictModes=no"]`,
      '22',
    );
    await machine.exec(
      'mkdir -p /home/alex/.ssh && cat > /home/alex/.ssh/authorized_keys',
      readFileSync(`${keyFile}.pub`, 'utf8'),
    );
    await reach(machine.port, link());
  }, 50_000);
  afterAll(async () => {
    rmSync(folder, { recursive: true });
    await machine?.stop();
  });

  test('runs many commands at the same time', async () => {
    const { call } = useHost({ link: link() });
    const run = (_: unknown, index: number) => call('ssh.run', [`echo ${index}; exit 1`, {}]);
    const answers = (await Promise.all(Array.from({ length: 30 }, run))) as { out: string; code: number }[];
    expect(answers.map(({ out, code }) => Number(out) + code)).toEqual(
      Array.from({ length: 30 }, (_, index) => index + 1),
    );
  });

  test('streams, opens a shell and resizes it', async () => {
    const { call } = useHost({ link: link() });
    const stream = await call('ssh.stream', ['printf "a\\303"; sleep 0.2; printf "\\251"; exit 2', {}]);
    expect(await take(stream)).toEqual([{ out: 'a' }, { out: 'é' }, { code: 2 }]);
    const typing = new Typing();
    const output = await call('ssh.shell', [{ cols: 90, rows: 20 }, typing]);
    typing.type('stty size\n');
    setTimeout(() => typing.type({ cols: 120, rows: 40 }, 'stty size; exit\n'), 700);
    const said = text(await take(output));
    expect(said).toContain('20 90');
    expect(said).toContain('40 120');
  });

  test('reads and writes files', async () => {
    const { call } = useHost({ link: link() });
    const data = Buffer.alloc(300_000, 'labstead');
    await call('ssh.write', ["~/it's here.bin", data]);
    expect(Buffer.from((await call('ssh.read', ["~/it's here.bin"])) as Uint8Array).equals(data)).toBe(true);
    await expect(call('ssh.read', ['/nothing/here'])).rejects.toMatchObject({ code: 'missing' });
    await expect(call('ssh.read', ['/etc/shadow'])).rejects.toMatchObject({ code: 'denied' });
    expect(text([(await call('ssh.read', ['/proc/version'])) as Uint8Array])).toContain('Linux');
  });

  test('stops after the time limit', async () => {
    const { call } = useHost({ link: link() });
    await expect(call('ssh.run', ['sleep 20', { timeout: '300ms' }])).rejects.toMatchObject({ code: 'timeout' });
  });

  test('refuses another host key and explains a wrong login', async () => {
    const trust = new MemoryTrust();
    const run = (given: object) => useHost({ link: link(given), trust }).call('ssh.run', ['true', {}]);
    await run({});
    const place = `one 127.0.0.1:${machine.port}`;
    expect(trust.seen.get(place)?.fingerprint).toMatch(/^SHA256:/);
    trust.seen.set(place, { kind: 'ssh', fingerprint: 'SHA256:other' });
    await expect(run({})).rejects.toMatchObject({ code: 'changed' });
    await expect(run({ id: 'two', fields: { password: 'wrong' } })).rejects.toMatchObject({ code: 'login' });
    await expect(run({ id: 'two', fields: { ...fields, passphrase: 'wrong' } })).rejects.toMatchObject({
      code: 'login',
    });
    await expect(run({ id: 'two', fields: {} })).rejects.toMatchObject({ code: 'input' });
  });
});
