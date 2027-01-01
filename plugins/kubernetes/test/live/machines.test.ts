import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { kubeconfig, type OpenCluster, openCluster } from './cluster.ts';
import { kubectl } from './forge.ts';

const config = process.env.LABSTEAD_TEST_CLUSTER!;
const container = process.env.LABSTEAD_TEST_NODE;
const guard = `apiVersion: policy/v1
kind: PodDisruptionBudget
metadata: { name: gallery, namespace: photos }
spec: { minAvailable: 1, selector: { matchLabels: { app: gallery-server } } }
`;

describe.skipIf(!kubeconfig)('machines', { timeout: 110_000 }, () => {
  let cluster: OpenCluster;
  beforeAll(async () => {
    await kubectl(config, ['apply', '-f', '-'], guard);
    cluster = await openCluster();
    cluster.watch();
    await cluster.collect('usage');
  }, 30_000);
  afterAll(() => cluster.close());
  const look = async (id: string) => {
    await cluster.collect('usage');
    return cluster.item('machine', id) as unknown as { state: string; takesApps: boolean };
  };
  const partsOn = (id: string) =>
    cluster.stage
      .all('part')
      .filter(
        (part) =>
          part.machine === id && !(part as { everywhere?: boolean }).everywhere && part.app !== 'kube-system/cluster',
      );

  test('never reboots a machine that is a container', async () => {
    await expect(cluster.stage.act('reboot', 'two')).rejects.toThrow('two is a container');
    await expect(cluster.stage.act('shutdown', 'two')).rejects.toThrow('two is a container');
  });

  test('moves apps away within their disruption budget', async () => {
    await cluster.stage.act('drain', 'two');
    expect(await look('two')).toMatchObject({ state: 'online', takesApps: false });
    expect(partsOn('two')).toEqual([]);
    await cluster.stage.act('allowApps', 'two');
    expect(await look('two')).toMatchObject({ takesApps: true });
  });

  test.skipIf(!container)('notices a machine that goes away and comes back', async () => {
    execFileSync('docker', ['stop', '-t', '1', container!]);
    try {
      await expect.poll(async () => (await look('three')).state, { timeout: 75_000, interval: 2000 }).toBe('offline');
      await cluster.collect('work');
      expect(cluster.stage.all('event')).toContainEqual(
        expect.objectContaining({ machine: 'three', type: 'outage', level: 'bad' }),
      );
    } finally {
      execFileSync('docker', ['start', container!]);
    }
    await expect.poll(async () => (await look('three')).state, { timeout: 30_000, interval: 1000 }).toBe('online');
  });
});
