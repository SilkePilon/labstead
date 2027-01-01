import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { describe, expect, test } from 'vitest';
import { lab, wanted } from './lab.ts';
import { useHost } from './setup.ts';

const answers = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect(port, '127.0.0.1');
    const finish = (good: boolean) => {
      socket.destroy();
      resolve(good);
    };
    socket.setTimeout(1500, () => finish(false));
    socket.on('data', () => finish(true)).on('error', () => finish(false));
  });

const all = Object.entries(lab.os?.machines ?? {});
const up = wanted ? await Promise.all(all.map(([, { port }]) => answers(port))) : [];
const machines = all.filter((_, index) => up[index]);

async function check([name, { address, port }]: (typeof machines)[number]) {
  const fields = { user: lab.os.username, key: readFileSync(lab.os.privateKey, 'utf8') };
  const { call } = useHost({ link: { via: 'ssh', address: `${address}:${port}`, fields } });
  const plain = ['echo "$A"; echo bad >&2; cat; exit 4', { input: 'in', env: { A: "it's" } }];
  expect(await call('ssh.run', plain), name).toEqual({ code: 4, out: "it's\nin", err: 'bad\n' });
  const root = await call('ssh.run', ['id -u; cat', { root: true, input: 'x' }]);
  expect(root, name).toMatchObject({ code: 0, out: '0\nx' });
}

describe.runIf(machines.length > 0)('SSH on the machines of the lab', () => {
  test(machines.map(([name]) => name).join(', '), async () => {
    await Promise.all(machines.map(check));
  }, 20_000);
});
