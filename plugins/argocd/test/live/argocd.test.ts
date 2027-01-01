import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { labConfig, type OpenCluster, openCluster } from '../../../kubernetes/test/live/cluster.ts';
import { ensureRepo, kubectl, putFile } from '../../../kubernetes/test/live/forge.ts';

const config = process.env.LABSTEAD_TEST_LAB!;
const space = 'labstead-argocd';
const manifest = (replicas: number) => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: echo
spec:
  replicas: ${replicas}
  selector: { matchLabels: { app: echo } }
  template:
    metadata: { labels: { app: echo } }
    spec:
      containers:
        - name: echo
          image: registry.k8s.io/pause:3.10
`;
const application = (repo: string) => `apiVersion: argoproj.io/v1alpha1
kind: Application
metadata: { name: echo, namespace: argocd }
spec:
  project: default
  source: { repoURL: ${repo}, targetRevision: main, path: echo }
  destination: { server: https://kubernetes.default.svc, namespace: ${space} }
  syncPolicy: { syncOptions: [CreateNamespace=true] }
`;
const replicas = () => kubectl(config, ['get', 'deployment', 'echo', '-n', space, '-o', 'jsonpath={.spec.replicas}']);

describe.skipIf(!labConfig)('Argo CD', { timeout: 120_000 }, () => {
  let kubernetes: OpenCluster;
  let argocd: OpenCluster;
  beforeAll(async () => {
    const repo = await ensureRepo('labstead-k8s-plugin');
    await putFile('labstead-k8s-plugin', 'echo/deployment.yaml', manifest(1), 'start with one');
    await kubectl(config, ['apply', '-f', '-'], application(repo));
    kubernetes = await openCluster({ config: labConfig! });
    argocd = await openCluster({
      folder: '../../../argocd/',
      config: labConfig!,
      items: (kind) => kubernetes.stage.all(kind),
    });
    argocd.watch();
    await kubernetes.collect('usage');
  }, 60_000);
  afterAll(async () => {
    await kubectl(config, ['delete', 'application', 'echo', '-n', 'argocd', '--ignore-not-found']);
    await kubectl(config, ['delete', 'namespace', space, '--ignore-not-found', '--wait=false']);
    await argocd.close();
    await kubernetes.close();
  }, 60_000);
  const look = async (id: string) => {
    const { error } = await argocd.collect('apps');
    if (error) throw error;
    return argocd.item('gitops', id);
  };

  test('shows sync, health and the reason', async () => {
    expect(await look('argocd/it-tools')).toMatchObject({
      state: 'outOfSync',
      health: 'healthy',
      problem: 'Differs: Deployment it-tools',
      repo: 'http://10.77.0.15:3000/alex/homelab',
      path: 'apps/it-tools',
      branch: 'main',
      automatic: true,
    });
    expect(argocd.item('gitops', 'argocd/cyberchef')).toMatchObject({ state: 'synced', health: 'degraded' });
    expect(await argocd.stage.ask('differences', 'argocd/it-tools')).toEqual([
      { kind: 'Deployment', name: 'it-tools', namespace: 'tools', state: 'Differs from git' },
    ]);
  });

  test('links apps of the cluster to their application', async () => {
    const { items, error } = await argocd.collect('links');
    if (error) throw error;
    expect(items.app).toContainEqual(
      expect.objectContaining({ id: 'tools/memos', gitops: 'argocd/memos', repoPath: 'apps/memos' }),
    );
    expect(items.app).toContainEqual(expect.objectContaining({ id: 'data/postgres', gitops: 'argocd/postgres' }));
  });

  test('syncs, rolls back, pauses and resumes', async () => {
    await argocd.stage.act('refresh', (await look('argocd/echo')).id);
    await argocd.stage.act('sync', 'argocd/echo');
    expect(await replicas()).toBe('1');
    const commit = await putFile('labstead-k8s-plugin', 'echo/deployment.yaml', manifest(2), 'use two');
    await argocd.stage.act('refresh', 'argocd/echo');
    expect(await look('argocd/echo')).toMatchObject({ state: 'outOfSync', commit });
    await argocd.stage.act('sync', 'argocd/echo');
    expect(await replicas()).toBe('2');
    expect(await look('argocd/echo')).toMatchObject({ state: 'synced', automatic: false });
    await argocd.stage.act('resume', 'argocd/echo');
    expect(await look('argocd/echo')).toMatchObject({ automatic: true });
    await argocd.stage.act('undo', 'argocd/echo');
    expect(await replicas()).toBe('1');
    expect(await look('argocd/echo')).toMatchObject({ automatic: false, state: 'outOfSync' });
    await argocd.stage.act('resume', 'argocd/echo');
    await kubectl(config, [
      'patch',
      'application',
      'echo',
      '-n',
      'argocd',
      '--type',
      'merge',
      '-p',
      '{"spec":{"syncPolicy":{"automated":{"selfHeal":true}}}}',
    ]);
    await expect.poll(replicas, { timeout: 30_000, interval: 1000 }).toBe('2');

    await kubernetes.collect('usage');
    await kubernetes.stage.act('stop', `${space}/echo`);
    await new Promise((resolve) => setTimeout(resolve, 15_000));
    expect(await replicas()).toBe('0');
    await kubernetes.collect('usage');
    await kubernetes.stage.act('start', `${space}/echo`);
    expect(await replicas()).toBe('2');
  });
});
