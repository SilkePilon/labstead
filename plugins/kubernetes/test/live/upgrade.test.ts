import { expect, test } from 'vitest';
import { kubeconfig, openCluster } from './cluster.ts';

const minor = process.env.LABSTEAD_TEST_UPGRADE;
const HOUR = 3_600_000;

test.skipIf(!kubeconfig || !minor)('updates the cluster itself', { timeout: HOUR }, async () => {
  const cluster = await openCluster();
  cluster.watch();
  const { error } = await cluster.collect('updates');
  if (error) throw error;
  const update = cluster.stage.all('update').find(({ id }) => id === `cluster/${minor}`) as unknown as {
    available: string;
  };
  const startedAt = Date.now();
  const say = setInterval(() => {
    for (const step of cluster.steps.splice(0))
      console.log(`${Math.round((Date.now() - startedAt) / 1000)} s  ${step}`);
  }, 1000);
  try {
    await cluster.call('updates.install', { update }, HOUR);
  } finally {
    clearInterval(say);
    for (const step of cluster.steps) console.log(step);
  }
  await cluster.collect('usage');
  const machines = cluster.stage.all('machine') as unknown as { state: string; takesApps: boolean }[];
  expect(machines.every(({ state, takesApps }) => state === 'online' && takesApps)).toBe(true);
  await cluster.collect('work');
  expect(cluster.stage.all('platform')[0]).toMatchObject({ version: update.available });
  await cluster.close();
});
