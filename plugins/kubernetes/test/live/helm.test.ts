import { describe, expect, test } from 'vitest';
import { kubeconfig, openCluster } from './cluster.ts';
import { MB, using } from './settings.ts';

describe.skipIf(!kubeconfig)('a release installed by hand', { timeout: 200_000 }, () => {
  const at = using(() => openCluster({ settings: { charts: 'podinfo=oci://ghcr.io/stefanprodan/charts' } }));

  test('upgrades a chart through helm', async () => {
    const { setup } = await at.read('web/podinfo');
    const chart = setup.chart === '6.15.0' ? '6.14.0' : '6.15.0';
    const files = await at.plan('web/podinfo', { chart, memory: 70 * MB });
    expect(files).toMatchObject([{ path: 'helm/web/podinfo.yaml' }]);
    await at.apply('web/podinfo', { chart }, files);
    expect((await at.read('web/podinfo')).setup).toMatchObject({ chart, memory: 70 * MB });
  });
});
