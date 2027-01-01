import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { openCluster } from './cluster.ts';

const path = process.env.LABSTEAD_TEST_KUBEADM;
const HOUR = 3_600_000;

test.skipIf(!path)('updates a kubeadm cluster', { timeout: HOUR }, async () => {
  const cluster = await openCluster({ config: readFileSync(path!, 'utf8') });
  cluster.watch();
  await cluster.collect('usage');
  const startedAt = Date.now();
  const say = setInterval(() => {
    for (const step of cluster.steps.splice(0))
      console.log(`${Math.round((Date.now() - startedAt) / 1000)} s  ${step}`);
  }, 1000);
  const update = { kind: 'update', id: 'cluster/1.37', name: 'Kubernetes', available: 'v1.37.4' };
  try {
    await expect(cluster.call('updates.install', { update: { ...update, available: 'v1.38.0' } })).rejects.toThrow(
      'one minor version at a time. 1.37 comes first',
    );
    await cluster.call('updates.install', { update }, HOUR);
  } finally {
    clearInterval(say);
  }
  await expect
    .poll(
      () =>
        cluster
          .collect('usage')
          .then(({ items }) => items.machine!.map(({ state, takesApps }) => `${state} ${takesApps}`)),
      { timeout: 60_000 },
    )
    .toEqual(['online true', 'online true']);
  await cluster.close();
});
