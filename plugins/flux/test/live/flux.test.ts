import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { type OpenCluster, openCluster } from '../../../kubernetes/test/live/cluster.ts';
import { ensureRepo, kubectl, putFile } from '../../../kubernetes/test/live/forge.ts';

const path = process.env.LABSTEAD_TEST_FLUX;
const space = 'labstead-flux';
const manifest = (replicas: number) => `apiVersion: apps/v1
kind: Deployment
metadata: { name: echo, namespace: ${space} }
spec:
  replicas: ${replicas}
  selector: { matchLabels: { app: echo } }
  template:
    metadata: { labels: { app: echo } }
    spec: { containers: [{ name: echo, image: "registry.k8s.io/pause:3.10" }] }
`;
const setup = (repo: string) => `apiVersion: v1
kind: Namespace
metadata: { name: ${space} }
---
apiVersion: source.toolkit.fluxcd.io/v1
kind: GitRepository
metadata: { name: own, namespace: ${space} }
spec: { interval: 1h, url: "${repo}", ref: { branch: main } }
---
apiVersion: kustomize.toolkit.fluxcd.io/v1
kind: Kustomization
metadata: { name: echo, namespace: ${space} }
spec: { interval: 1h, path: ./flux, prune: true, sourceRef: { kind: GitRepository, name: own } }
`;
const replicas = () => kubectl(path!, ['get', 'deployment', 'echo', '-n', space, '-o', 'jsonpath={.spec.replicas}']);

describe.skipIf(!path)('Flux', { timeout: 120_000 }, () => {
  let kubernetes: OpenCluster;
  let flux: OpenCluster;
  beforeAll(async () => {
    const config = readFileSync(path!, 'utf8');
    const repo = await ensureRepo('labstead-k8s-plugin');
    await putFile('labstead-k8s-plugin', 'flux/deployment.yaml', manifest(1), 'start with one');
    await kubectl(path!, ['apply', '-f', '-'], setup(repo));
    kubernetes = await openCluster({ config });
    flux = await openCluster({ folder: '../../../flux/', config, items: (kind) => kubernetes.stage.all(kind) });
    flux.watch();
    await kubernetes.collect('usage');
  }, 60_000);
  afterAll(async () => {
    await kubectl(path!, [
      'delete',
      'kustomization.kustomize.toolkit.fluxcd.io',
      'echo',
      '-n',
      space,
      '--ignore-not-found',
    ]);
    await kubectl(path!, ['delete', 'namespace', space, '--ignore-not-found', '--wait=false']);
    await flux.close();
    await kubernetes.close();
  }, 60_000);
  const look = async (id: string) => {
    const { error } = await flux.collect('apps');
    if (error) throw error;
    return flux.item('gitops', id);
  };

  test('shows what is fine, paused and broken', async () => {
    expect(await look('Kustomization/flux-system/infrastructure')).toMatchObject({
      state: 'synced',
      health: 'healthy',
      repo: 'http://10.77.0.15:3000/alex/fleet',
      path: 'infrastructure',
      branch: 'main',
      commit: expect.stringMatching(/^[0-9a-f]{40}$/),
      automatic: true,
    });
    expect(flux.item('gitops', 'Kustomization/flux-system/recipes')).toMatchObject({
      state: 'outOfSync',
      health: 'failed',
      problem: expect.stringMatching(/Path not found|A file has an error/),
    });
    expect(flux.stage.all('gitops').some((item) => (item as { problem?: string }).problem === 'Paused in Flux')).toBe(
      true,
    );
    expect(await flux.stage.ask('updater')).toMatchObject({ active: false });
  });

  test('links apps to the release or Kustomization that made them', async () => {
    const { items, error } = await flux.collect('links');
    if (error) throw error;
    expect(items.app).toContainEqual(
      expect.objectContaining({ id: 'web/podinfo', gitops: 'HelmRelease/web/podinfo', repoPath: 'infrastructure' }),
    );
  });

  test('syncs a change, pauses and resumes', async () => {
    await flux.stage.act('sync', (await look(`Kustomization/${space}/echo`)).id);
    expect(await replicas()).toBe('1');
    const commit = await putFile('labstead-k8s-plugin', 'flux/deployment.yaml', manifest(2), 'use two');
    await flux.stage.act('sync', `Kustomization/${space}/echo`);
    expect(await replicas()).toBe('2');
    expect(await look(`Kustomization/${space}/echo`)).toMatchObject({ state: 'synced', commit });
    await flux.stage.act('pause', `Kustomization/${space}/echo`);
    expect(await look(`Kustomization/${space}/echo`)).toMatchObject({ problem: 'Paused in Flux', automatic: false });
    await expect(flux.stage.act('sync', `Kustomization/${space}/echo`)).rejects.toThrow('paused');
    await flux.stage.act('resume', `Kustomization/${space}/echo`);
    expect(await look(`Kustomization/${space}/echo`)).toMatchObject({ automatic: true });
  });
});
