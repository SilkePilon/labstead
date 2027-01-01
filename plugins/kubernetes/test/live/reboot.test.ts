import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { openCluster } from './cluster.ts';

const path = process.env.LABSTEAD_TEST_REBOOT;

test.skipIf(!path)('reboots a real machine and waits for it', { timeout: 300_000 }, async () => {
  const cluster = await openCluster({ config: readFileSync(path!, 'utf8') });
  cluster.watch();
  await cluster.collect('usage');
  const machine = cluster.stage.all('machine')[0] as unknown as { id: string; type: string; machineId?: string };
  expect(machine.type).toBe('virtual');
  expect(machine.machineId).toMatch(/^[0-9a-f]{32}$/);
  const item = { kind: 'machine', id: machine.id, name: machine.id };
  const before = (await cluster.run(item, 'cat /proc/sys/kernel/random/boot_id')).out;
  await cluster.stage.act('reboot', machine.id);
  const after = (await cluster.run(item, 'cat /proc/sys/kernel/random/boot_id')).out;
  expect(after).toHaveLength(37);
  expect(after).not.toBe(before);
  await cluster.close();
});
