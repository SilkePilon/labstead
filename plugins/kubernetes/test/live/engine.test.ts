import { join } from 'node:path';
import { expect, test } from 'vitest';
import { openSite, removeSite } from '../../../../apps/server/test/plugins/site.ts';
import { labConfig } from './cluster.ts';

test.skipIf(!labConfig)('joins the cluster and Argo CD in the real server', { timeout: 60_000 }, async () => {
  const site = await openSite({ folder: join(import.meta.dirname, '../../..') });
  try {
    const { id } = await site.call('connections.save', { plugin: 'kubernetes', fields: { kubeconfig: labConfig! } });
    await site.call('plugins.turn', { id: 'argocd', on: true });
    await site.until(() => site.connection(id)?.state === 'connected' && site.ids('app').length > 5, 30_000);
    await site.until(() => site.ids('gitops').length > 5, 30_000);
    await site.until(() => {
      site.core.plugins.refresh(site.core.plugins.connections().find(({ of }) => of === id)!.id, {
        collector: 'links',
      });
      return site.one('app', 'memos')?.gitops;
    }, 20_000);
    expect(site.one('app', 'memos')).toMatchObject({
      name: 'Memos',
      gitops: 'memos',
      repoPath: 'apps/memos',
      platform: 'k3s',
      state: 'running',
    });
    expect(site.core.items.all('part').find((part) => part.app === 'memos')).toMatchObject({ volumes: ['memos-data'] });
    expect(site.core.plugins.able('app', 'memos', 'setup')).toMatchObject({ plugin: 'kubernetes' });
    const lines: string[] = [];
    const source = site.core.plugins.able('app', 'memos', 'logs')!;
    const me = { me: { id: 'alex', name: 'Alex', kind: 'user', level: 'owner', apps: null, can: {} } } as never;
    for await (const { text } of site.core.plugins.stream<{ text: string }>(
      source.connection,
      ['logs', 'read'],
      { item: site.one('app', 'memos'), query: { lines: 5 } } as never,
      me,
    ))
      lines.push(text);
    expect(lines.length).toBeGreaterThan(0);
  } finally {
    await site.stop();
    removeSite(site);
  }
});
