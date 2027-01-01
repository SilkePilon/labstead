import { fixture, openPlugin } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { Overview, readSource, slimKustomization, slimRelease } from '../src/items.ts';

const folder = new URL('../', import.meta.url);

test('reads Kustomizations and releases', async () => {
  await using plugin = await openPlugin(folder, {
    answers: await fixture(new URL('./fixtures/fleet.json', import.meta.url)),
  });
  const { gitops } = await plugin.collect('apps');
  const byId = Object.fromEntries(gitops!.map((item) => [item.id, item]));
  expect(byId['Kustomization/flux-system/infrastructure']).toMatchObject({
    state: 'synced',
    health: 'healthy',
    path: 'infrastructure',
    branch: 'main',
    commit: expect.stringMatching(/^[0-9a-f]{40}$/),
  });
  expect(byId['Kustomization/flux-system/recipes']).toMatchObject({
    state: 'outOfSync',
    health: 'failed',
    problem: 'Path not found in the repository',
  });
  expect(byId['Kustomization/flux-system/homepage']).toMatchObject({
    problem: 'Paused in Flux',
    automatic: false,
    cannot: ['pause'],
  });
  expect(byId['HelmRelease/web/podinfo']).toMatchObject({
    state: 'synced',
    path: expect.stringMatching(/^podinfo 6\.16\.0/),
    branch: 'main',
  });
});

const meta = (name: string, labels = {}) => ({ name, namespace: 'flux-system', uid: name, generation: 2, labels });
const git = readSource('GitRepository')({
  metadata: meta('fleet'),
  spec: { url: 'ssh://git@git.example.com/alex/fleet', ref: { branch: 'main' } },
  status: { artifact: { revision: `main@sha1:${'b'.repeat(40)}` } },
});
const kustomization = (status: object, spec = {}) =>
  slimKustomization({
    metadata: meta('apps'),
    spec: { path: './apps', sourceRef: { kind: 'GitRepository', name: 'fleet' }, ...spec },
    status: { observedGeneration: 2, lastAppliedRevision: `main@sha1:${'a'.repeat(40)}`, ...status },
  });
const ready = (status: string, reason: string, message = '') => ({
  conditions: [{ type: 'Ready', status, reason, message, observedGeneration: 2 }],
});

test('tells waiting, failing and outdated apart', () => {
  const read = (status: object) => new Overview([kustomization(status)], [git]).read()[0];
  expect(
    read(ready('False', 'DependencyNotReady', "dependency 'flux-system/infrastructure' is not ready")),
  ).toMatchObject({ state: 'outOfSync', health: 'degraded', problem: 'Waits for infrastructure' });
  expect(read(ready('False', 'BuildFailed', 'kustomize build failed: accumulating resources'))).toMatchObject({
    health: 'failed',
    problem: 'A file has an error',
  });
  expect(read(ready('Unknown', 'Progressing'))).toMatchObject({ state: 'syncing' });
  expect(read(ready('True', 'ReconciliationSucceeded'))).toMatchObject({
    state: 'outOfSync',
    commit: 'a'.repeat(40),
    repo: 'ssh://git@git.example.com/alex/fleet',
  });
});

test('finds the repository of a release through what installed it', () => {
  const release = slimRelease({
    metadata: {
      ...meta('photos', {
        'kustomize.toolkit.fluxcd.io/name': 'apps',
        'kustomize.toolkit.fluxcd.io/namespace': 'flux-system',
      }),
      namespace: 'media',
    },
    spec: { chart: { spec: { chart: 'photos', sourceRef: { kind: 'HelmRepository', name: 'charts' } } } },
    status: {
      ...ready('True', 'UpgradeSucceeded'),
      history: [{ chartName: 'photos', chartVersion: '1.2.0', name: 'photos' }],
    },
  });
  const view = new Overview([kustomization(ready('True', 'ReconciliationSucceeded')), release], [git]);
  expect(view.placeOf(release)).toEqual({ repo: 'ssh://git@git.example.com/alex/fleet', branch: 'main', path: 'apps' });
  expect(release.release).toEqual({ space: 'media', name: 'photos' });
});
