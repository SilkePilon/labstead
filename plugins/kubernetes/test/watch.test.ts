import { chunks, openPlugin, reply, series } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('../', import.meta.url);
const pod = (name: string, version: string, ready = true) => ({
  metadata: {
    name,
    namespace: 'media',
    uid: name,
    resourceVersion: version,
    creationTimestamp: '2027-01-01T10:00:00Z',
    labels: { app: name },
  },
  spec: { nodeName: 'nas', containers: [{ name: 'main', image: 'ghcr.io/alex/photos:1.2.0' }] },
  status: {
    phase: 'Running',
    conditions: [{ type: 'Ready', status: ready ? 'True' : 'False' }],
    containerStatuses: [
      { name: 'main', ready, restartCount: 0, state: { running: { startedAt: '2027-01-01T10:00:00Z' } } },
    ],
  },
});
const list = (version: string, ...items: object[]) => ({ metadata: { resourceVersion: version }, items });
const line = (type: string, object: object) => `${JSON.stringify({ type, object })}\n`;
const empty = Object.fromEntries(
  [
    '/api/v1/nodes',
    '/api/v1/services',
    '/api/v1/persistentvolumeclaims',
    '/api/v1/persistentvolumes',
    '/api/v1/events',
    '/apis/apps/v1/deployments',
    '/apis/apps/v1/statefulsets',
    '/apis/apps/v1/daemonsets',
    '/apis/batch/v1/jobs',
    '/apis/batch/v1/cronjobs',
    '/apis/networking.k8s.io/v1/ingresses',
    '/apis/networking.k8s.io/v1/ingressclasses',
    '/apis/storage.k8s.io/v1/storageclasses',
  ].map((path) => [`GET ${path}`, list('1')]),
);
const watched = (version: string) =>
  `GET /api/v1/pods?allowWatchBookmarks=true&resourceVersion=${version}&timeoutSeconds=280&watch=true`;

test('follows changes, keeps bookmarks and starts again when its version is too old', async () => {
  await using plugin = await openPlugin(folder, {
    answers: {
      ...empty,
      'GET /version': { gitVersion: 'v1.37.4' },
      'GET /apis': { groups: [] },
      'GET /api/v1/pods': series(list('10', pod('photos', '9')), list('90', pod('photos', '9'), pod('movies', '80'))),
      [watched('10')]: chunks(
        line('ADDED', pod('music', '12')),
        line('BOOKMARK', { metadata: { resourceVersion: '40' } }),
      ),
      [watched('40')]: chunks(
        line('DELETED', pod('music', '41')),
        line('ERROR', { code: 410, reason: 'Expired', message: 'too old resource version' }),
      ),
      [watched('90')]: reply(500),
    },
  });
  const closing = new AbortController();
  const watching = plugin.stage.watch(closing.signal).catch(() => {});
  const names = () => plugin.published.flatMap(({ app }) => (app ? [app.map(({ name }) => name).sort()] : []));
  await expect.poll(names, { timeout: 15_000 }).toContainEqual(['Movies', 'Photos']);
  const paths = plugin.sent.map(({ path, query }) => `${path} ${query?.resourceVersion ?? ''}`);
  expect(paths).toContain('/api/v1/pods 10');
  expect(paths).toContain('/api/v1/pods 40');
  expect(names().at(-1)).toEqual(['Movies', 'Photos']);
  closing.abort();
  await watching;
});
