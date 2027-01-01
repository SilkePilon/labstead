import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { explainFault, readApplication, slimApplication, webLink } from '../src/apps.ts';

const folder = new URL('../', import.meta.url);
const path = 'GET /apis/argoproj.io/v1alpha1/applications';

test('reads every application', async () => {
  await using plugin = await openPlugin(folder, {
    answers: await fixture(new URL('./fixtures/homelab.json', import.meta.url)),
  });
  const { gitops } = await plugin.collect('apps');
  const byId = Object.fromEntries(gitops!.map((item) => [item.id, item]));
  expect(byId['argocd/it-tools']).toMatchObject({
    name: 'IT Tools',
    state: 'outOfSync',
    health: 'healthy',
    problem: 'Differs: Deployment it-tools',
    path: 'apps/it-tools',
  });
  expect(byId['argocd/memos']).toMatchObject({
    state: 'synced',
    commit: expect.stringMatching(/^[0-9a-f]{40}$/),
    syncedAt: expect.any(Number),
  });
  expect(byId['argocd/memos']).not.toHaveProperty('problem');
});

test('says when Argo CD is missing', async () => {
  await using plugin = await openPlugin(folder, {
    answers: { [path]: reply(404, { message: 'the server could not find the requested resource' }) },
  });
  await expect(plugin.test()).rejects.toThrow('Argo CD is not installed in this cluster');
});

const thing = (status: object, spec: object = {}) => ({
  metadata: { name: 'photos', namespace: 'argocd', uid: '1' },
  spec: { source: { repoURL: 'git@git.home.example:alex/lab.git', path: 'photos', targetRevision: 'HEAD' }, ...spec },
  status,
});

test.each([
  [
    {
      sync: { status: 'Unknown' },
      conditions: [{ type: 'ComparisonError', message: 'rpc error: authentication required' }],
    },
    { state: 'outOfSync', health: 'failed', problem: 'No access to the repository' },
  ],
  [{ sync: { status: 'OutOfSync' }, operationState: { phase: 'Running' } }, { state: 'syncing' }],
  [
    {
      sync: { status: 'OutOfSync' },
      operationState: {
        phase: 'Failed',
        message: 'Deployment.apps "photos" is invalid: spec.selector: field is immutable',
      },
    },
    { state: 'outOfSync', problem: 'A field that cannot change was changed' },
  ],
  [
    { sync: { status: 'Synced' }, health: { status: 'Progressing' } },
    { state: 'synced', health: 'rebuilding' },
  ],
])('explains %j', (status, expected) => {
  expect(readApplication(slimApplication(thing(status)), 'https://argo.home.example')).toMatchObject({
    ...expected,
    repo: 'ssh://git@git.home.example/alex/lab',
    link: 'https://argo.home.example/applications/argocd/photos',
  });
});

test('takes the git source when a chart and a values repository are combined', () => {
  const app = slimApplication(
    thing(
      { sync: { status: 'Synced', revisions: ['6.1.0', 'a'.repeat(40)] } },
      {
        source: undefined,
        sources: [
          { repoURL: 'https://charts.example.com', chart: 'photos', targetRevision: '6.1.0' },
          { repoURL: 'https://git.example.com/alex/lab.git', targetRevision: 'main', ref: 'values' },
        ],
      },
    ),
  );
  expect(app).toMatchObject({
    chart: 'photos 6.1.0',
    from: { chart: 'photos', chartSource: 'https://charts.example.com', chartVersion: '6.1.0' },
    repo: 'https://git.example.com/alex/lab.git',
    revision: 'a'.repeat(40),
  });
});

test('keeps unknown faults short and links clean', () => {
  expect(explainFault('x'.repeat(500))).toHaveLength(161);
  expect(webLink('ssh://git@git.example.com:2222/alex/lab.git')).toBe('ssh://git@git.example.com:2222/alex/lab');
  expect(webLink('https://user:secret@git.example.com/alex/lab.git')).toBe('https://git.example.com/alex/lab');
});

test('a chart repository is not a git repository', () => {
  const source = { repoURL: 'https://kubereboot.github.io/charts', chart: 'kured', targetRevision: '5.6.0' };
  const thing = { metadata: { uid: '1', name: 'kured', namespace: 'argocd' }, spec: { source } };
  const slim = slimApplication(thing as never);
  expect(slim.repo).toBeUndefined();
  expect(slim.from).toMatchObject({ chart: 'kured', chartSource: 'https://kubereboot.github.io/charts' });
  expect(readApplication(slim, undefined).repo).toBeUndefined();
});
