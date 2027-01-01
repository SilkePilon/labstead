import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readLab, run, whyIdle } from './lab.ts';
import { UpdatesSite } from './site.ts';

const wanted = [
  ['debian-12', 'apt'],
  ['rocky-9', 'dnf'],
  ['alpine', 'apk'],
] as const;
const here = readLab().os?.machines ?? {};
const missing = wanted.map(([name]) => name).filter((name) => !here[name]);
const idle =
  (await whyIdle('os')) ||
  (missing.length ? `Start the machines with "lab/lab up os --with ${missing.join(',')}" and run this test again` : '');

const onMachine = (name: string, script: string) => {
  const { username, privateKey, machines } = readLab().os!;
  const { address, port } = machines[name]!;
  return run('ssh', [
    ...['-i', privateKey, '-p', String(port), '-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=/dev/null'],
    ...['-o', 'LogLevel=ERROR', '-o', 'ConnectTimeout=5', `${username}@${address}`, `sudo -n sh -c '${script}'`],
  ]);
};
const startOf = (name: string) => onMachine(name, 'stat -c %Y /proc/1');

describe.skipIf(idle)(`updates of systems${idle && `. ${idle}`}`, () => {
  const site = new UpdatesSite({ plugins: ['ssh', 'system'] });
  const machines = new Map<string, string>();

  beforeAll(async () => {
    await site.open();
    const { username, privateKey, machines: places } = readLab().os!;
    await site.owner.call('plugins.turn', { id: 'system', on: true });
    await site.owner.call('plugins.settings', { id: 'system', settings: { reboot: true } });
    const key = readFileSync(privateKey, 'utf8');
    for (const [name] of wanted) {
      const { address, port } = places[name]!;
      const connection = await site.connect('ssh', { address: `${address}:${port}`, user: username, key }, name);
      const machine = await site.until(`machine ${name}`, () =>
        site.view
          .list('items:machine')
          .find(({ from }) => (from as { connection: string }[]).some((one) => one.connection === connection)),
      );
      machines.set(name, machine.id);
    }
  });
  afterAll(() => site.close());

  it.concurrent.each(wanted)(
    '%s: installs with %s and restarts when needed',
    async (name, tool) => {
      const machine = machines.get(name)!;
      const offer = await site.until(
        `packages of ${name}`,
        () =>
          (site.view.list('waiting') as { id: string; target?: { id: string } }[]).find(
            ({ id, target }) => target?.id === machine && id.endsWith(tool),
          ),
        200_000,
      );
      const before = await startOf(name);
      const waiting = site.waiting(offer.id)!;
      expect(waiting).toMatchObject({ type: 'packages', size: 'packages', target: { kind: 'machine' } });
      expect(waiting.packages!.length).toBeGreaterThan(0);
      await site.install({ ids: [offer.id], when: 'now' });
      await site.until(`step of ${name}`, () => site.waiting(offer.id)?.steps.some(({ text }) => text), 60_000);
      const [done] = await site.ended(machine, 1, 600_000);
      expect(done).toMatchObject({ state: 'installed', type: 'packages' });
      if (waiting.needs.includes('reboot')) expect(await startOf(name)).not.toBe(before);
      const left = site.waiting(offer.id);
      expect(left === undefined || left.state === 'installed').toBe(true);
    },
    800_000,
  );
});
