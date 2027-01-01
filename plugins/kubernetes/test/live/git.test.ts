import { fileURLToPath } from 'node:url';
import type { SetupFile } from '@labstead/sdk';
import { describe, expect, test } from 'vitest';
import { labConfig, openCluster } from './cluster.ts';
import { changed, MB, using } from './settings.ts';

describe.skipIf(!labConfig)('settings of apps in git', { timeout: 60_000 }, () => {
  const folder = fileURLToPath(new URL('../../../../lab/k3s/repo/', import.meta.url));
  const repo = 'http://10.77.0.15:3000/alex/homelab.git';
  const at = using(() => openCluster({ config: labConfig!, repos: { [repo]: folder } }));

  test('changes the manifest in the repository', async () => {
    const files = await at.plan('tools/memos', {
      memory: 192 * MB,
      image: 'ghcr.io/usememos/memos:0.99.0',
      storage: [{ id: 'tools/memos-data', name: 'memos-data', path: '/var/opt/memos', size: 2 * 2 ** 30 }],
    });
    expect(files).toMatchObject([
      { path: 'apps/memos/deployment.yaml', repo, branch: 'main' },
      { path: 'apps/memos/volume.yaml', repo, branch: 'main' },
    ]);
    expect(changed(files[0]!)).toEqual(['image: ghcr.io/usememos/memos:0.99.0', 'memory: 192Mi']);
    expect(changed(files[1]!)).toEqual(['storage: 2Gi']);
  });

  test('lists the files of an app', async () => {
    const files = await at.cluster.call<SetupFile[]>('setup.files', { item: at.cluster.item('app', 'tools/memos') });
    expect(files.map(({ path }) => path).sort()).toEqual([
      'apps/memos/deployment.yaml',
      'apps/memos/ingress.yaml',
      'apps/memos/service.yaml',
      'apps/memos/volume.yaml',
      'bootstrap/memos.yaml',
    ]);
  });
});
