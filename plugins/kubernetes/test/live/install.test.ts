import { fileURLToPath } from 'node:url';
import type { AppPlan, Change } from '@labstead/sdk';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { kubeconfig, labConfig, type OpenCluster, openCluster } from './cluster.ts';

const plan: AppPlan = {
  id: 'greeter',
  name: 'Greeter',
  services: [
    {
      name: 'web',
      image: 'ghcr.io/stefanprodan/podinfo:6.15.0',
      ports: [{ inside: 9898, web: true }],
      variables: [
        { name: 'PODINFO_UI_MESSAGE', value: 'Hello' },
        { name: 'API_TOKEN', value: 'abcdefgh' },
      ],
      memory: 64 * 2 ** 20,
      health: { path: '/healthz' },
      needs: ['cache'],
    },
    {
      name: 'cache',
      image: 'public.ecr.aws/docker/library/busybox:1.37.0',
      command: ['sh', '-c', 'date > /data/started; sleep 100000'],
      volumes: [{ name: 'data', path: '/data', size: '1Gi' }],
      health: { command: 'test -s /data/started' },
    },
  ],
};

describe.skipIf(!kubeconfig)('without git', { timeout: 180_000 }, () => {
  let cluster: OpenCluster;
  beforeAll(async () => {
    cluster = await openCluster();
    cluster.watch();
    await cluster.collect('usage');
  }, 60_000);
  afterAll(() => cluster.close());

  test('installs an app, shows it as one and removes it with its data', async () => {
    const { files, warnings } = await cluster.call<{ files: Change[]; warnings: string[] }>('installer.plan', {
      app: plan,
    });
    expect(files.map(({ path }) => path)).toEqual([
      'greeter/namespace.yaml',
      'greeter/web.yaml',
      'greeter/cache.yaml',
      'greeter/secrets.yaml',
    ]);
    expect(files[1]!.after).toContain('host: greeter.home.example');
    expect(files[1]!.after).not.toContain('abcdefgh');
    expect(warnings).toEqual([]);
    await cluster.call('installer.install', { app: plan, files }, 120_000);
    await cluster.collect('usage');
    expect(cluster.item('app', 'greeter/greeter')).toMatchObject({
      name: 'Greeter',
      state: 'running',
      version: '6.15.0',
      hosts: ['greeter.home.example'],
    });
    await expect(cluster.call('installer.plan', { app: plan })).rejects.toThrow('already an app');
    await cluster.call('installer.remove', { item: cluster.item('app', 'greeter/greeter'), data: true }, 120_000);
    await expect
      .poll(async () => (await cluster.collect('usage')).items.app!.map(({ id }) => id), {
        timeout: 60_000,
        interval: 1000,
      })
      .not.toContain('greeter/greeter');
  });
});

describe.skipIf(!labConfig)('with git', { timeout: 60_000 }, () => {
  test('follows the layout of the repository', async () => {
    const repo = 'http://10.77.0.15:3000/alex/homelab.git';
    await withLab(
      async (cluster) => {
        const { files, warnings } = await cluster.call<{ files: Change[]; warnings: string[] }>('installer.plan', {
          app: plan,
        });
        expect(files.map(({ path, repo: from }) => `${from ? 'git' : 'cluster'} ${path}`)).toEqual([
          'git apps/greeter/namespace.yaml',
          'git apps/greeter/web.yaml',
          'git apps/greeter/cache.yaml',
          'git bootstrap/greeter.yaml',
          'cluster greeter/secrets.yaml',
        ]);
        expect(files[3]!.after).toMatch(/name: greeter[\s\S]*path: apps\/greeter[\s\S]*namespace: greeter/);
        expect(warnings).toEqual(['Passwords are kept in a Secret in the cluster, not in git']);
      },
      { [repo]: fileURLToPath(new URL('../../../../lab/k3s/repo/', import.meta.url)) },
    );
  });
});

async function withLab(run: (cluster: OpenCluster) => Promise<void>, repos: Record<string, string>): Promise<void> {
  const cluster = await openCluster({ config: labConfig!, repos });
  try {
    await cluster.collect('usage');
    await run(cluster);
  } finally {
    await cluster.close();
  }
}
