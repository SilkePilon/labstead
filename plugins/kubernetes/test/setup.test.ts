import { gzipSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import {
  machineEdits,
  type Place,
  placesFor,
  resourceEdits,
  variableEdits,
  workloadEdits,
} from '../src/setup/fields.ts';
import { cleanManifest } from '../src/setup/manifest.ts';
import { gunzip, gunzipStart } from '../src/setup/unpack.ts';
import { findImage, valueEdits } from '../src/setup/values.ts';

const MB = 2 ** 20;
const places: Place[] = [
  { name: 'nas', arch: 'amd64', labels: { 'kubernetes.io/hostname': 'nas', 'kubernetes.io/arch': 'amd64' } },
  {
    name: 'mini',
    arch: 'amd64',
    labels: { 'kubernetes.io/hostname': 'mini', 'kubernetes.io/arch': 'amd64', disk: 'fast' },
  },
  { name: 'pi', arch: 'arm64', labels: { 'kubernetes.io/hostname': 'pi', 'kubernetes.io/arch': 'arm64' } },
];
const shown = (edits: { path: unknown[]; value?: unknown; remove?: boolean }[]) =>
  Object.fromEntries(
    edits.map(({ path, value, remove }) => [
      path.map((step) => (typeof step === 'object' ? Object.values(step!)[0] : step)).join('.'),
      remove ? 'removed' : value,
    ]),
  );

describe('changes of a workload', () => {
  test('keeps the reserved memory below the limit', () => {
    const now = { limits: { memory: '512Mi', cpu: '1' }, requests: { memory: '256Mi', cpu: '500m' } };
    expect(shown(resourceEdits([], now, { memory: 128 * MB }))).toEqual({
      'limits.memory': '128Mi',
      'requests.memory': '128Mi',
    });
    expect(shown(resourceEdits([], now, { cpu: 0.25 }))).toEqual({ 'limits.cpu': '250m', 'requests.cpu': '250m' });
    expect(shown(resourceEdits([], now, { memory: null, cpu: null }))).toEqual({
      'limits.memory': 'removed',
      'limits.cpu': 'removed',
    });
    expect(resourceEdits([], undefined, { memory: null })).toEqual([]);
  });

  test('knows which machines an app may use and changes that', () => {
    expect(placesFor({}, places)).toEqual(['nas', 'mini', 'pi']);
    expect(placesFor({ nodeSelector: { disk: 'fast' } }, places)).toEqual(['mini']);
    const some = {
      affinity: {
        nodeAffinity: {
          requiredDuringSchedulingIgnoredDuringExecution: {
            nodeSelectorTerms: [
              { matchExpressions: [{ key: 'kubernetes.io/hostname', operator: 'In', values: ['nas', 'pi'] }] },
            ],
          },
        },
      },
    };
    expect(placesFor(some, places)).toEqual(['nas', 'pi']);
    expect(shown(machineEdits([], {}, ['pi'], places))).toEqual({ nodeSelector: { 'kubernetes.io/arch': 'arm64' } });
    expect(shown(machineEdits([], {}, ['mini'], places))).toEqual({
      nodeSelector: { 'kubernetes.io/hostname': 'mini' },
    });
    expect(shown(machineEdits([], {}, ['nas', 'mini'], places))).toEqual({
      nodeSelector: { 'kubernetes.io/arch': 'amd64' },
    });
    expect(shown(machineEdits([], some, ['nas', 'mini', 'pi'], places))).toEqual({ affinity: 'removed' });
    const list = machineEdits([], { nodeSelector: { zone: 'home' } }, ['mini', 'pi'], places);
    expect(list).toHaveLength(1);
    expect(list[0]!.value).toEqual([
      { matchExpressions: [{ key: 'kubernetes.io/hostname', operator: 'In', values: ['mini', 'pi'] }] },
    ]);
    expect(() => machineEdits([], {}, [], places)).toThrow('at least one machine');
  });

  test('touches only variables that changed', () => {
    const container = {
      env: [
        { name: 'A', value: '1' },
        { name: 'B', value: '2' },
        { name: 'C', valueFrom: { secretKeyRef: { name: 's', key: 'c' } } },
        { name: 'D', valueFrom: { configMapKeyRef: { name: 'm', key: 'd' } } },
      ],
    };
    const given = new Map([
      ['D', 'shown'],
      ['E', 'from a list'],
    ]);
    const wanted = [
      { name: 'A', value: '1' },
      { name: 'C', secret: 's, c' },
      { name: 'D', value: 'shown' },
      { name: 'E', value: 'from a list' },
      { name: 'F', value: 'new' },
    ];
    expect(shown(variableEdits([], container, wanted, given))).toEqual({
      'env.B': 'removed',
      'env.F': { name: 'F', value: 'new' },
    });
  });

  test('sets the health check from a waiting time', () => {
    const thing = {
      spec: { template: { spec: { containers: [{ name: 'main', livenessProbe: { periodSeconds: 30 } }] } } },
    };
    expect(shown(workloadEdits(thing, 'main', { wait: 300_000 }, places, new Map()))).toEqual({
      'spec.template.spec.containers.main.livenessProbe.failureThreshold': 10,
    });
    expect(shown(workloadEdits(thing, 'main', { wait: null }, places, new Map()))).toEqual({
      'spec.template.spec.containers.main.livenessProbe': 'removed',
    });
  });
});

describe('values of a chart', () => {
  const plain = {
    image: { repository: 'ghcr.io/alex/photos', tag: 'v1.2.0' },
    replicaCount: 1,
    resources: { limits: { memory: '256Mi' } },
    postgres: { image: { repository: 'postgres', tag: '18' }, resources: {} },
  };
  const template = {
    controllers: {
      main: {
        containers: {
          main: {
            image: { repository: 'lscr.io/photos', tag: '1.0' },
            env: { TZ: 'Europe/Amsterdam' },
            resources: { limits: { memory: '1Gi' } },
          },
        },
      },
    },
  };

  test('finds the image and what stands next to it', () => {
    expect(findImage(plain, 'ghcr.io/alex/photos:v1.2.0')).toMatchObject({ path: ['image'], tagKey: 'tag' });
    expect(findImage(plain, 'docker.io/library/postgres:18')).toMatchObject({ path: ['postgres', 'image'] });
    expect(shown(valueEdits(plain, undefined, 'docker.io/library/postgres:18', { memory: 512 * MB }).edits)).toEqual({
      'postgres.resources.limits.memory': '512Mi',
    });
    expect(
      shown(
        valueEdits(template, undefined, 'lscr.io/photos:1.0', {
          image: 'lscr.io/photos:1.1',
          memory: 2048 * MB,
          variables: [
            { name: 'TZ', value: 'Europe/Amsterdam' },
            { name: 'LOG', value: 'info' },
          ],
        }).edits,
      ),
    ).toEqual({
      'controllers.main.containers.main.image.tag': '1.1',
      'controllers.main.containers.main.resources.limits.memory': '2Gi',
      'controllers.main.containers.main.env.LOG': 'info',
    });
  });

  test('says what the values do not have', () => {
    expect(
      valueEdits({}, undefined, 'ghcr.io/alex/photos:v1.2.0', { image: 'ghcr.io/alex/photos:v1.3.0' }).missing,
    ).toEqual(['image']);
    expect(
      valueEdits({ tunnel: 'x:1' }, plain, 'ghcr.io/alex/photos:v1.2.0', {
        image: 'ghcr.io/alex/photos:v1.3.0',
        replicas: 2,
      }).edits,
    ).toMatchObject([
      { path: ['image', 'tag'], value: 'v1.3.0' },
      { path: ['replicaCount'], value: 2 },
    ]);
  });
});

test('unpacks what Helm stores', async () => {
  const text = JSON.stringify({
    chart: {
      metadata: { name: 'photos', version: '1.2.0' },
      templates: Array.from({ length: 3000 }, (_, index) => `template ${index * 7919}`),
    },
  });
  for (const level of [0, 1, 9]) {
    const packed = gzipSync(text, { level });
    expect(new TextDecoder().decode(await gunzip(packed, async () => {}))).toBe(text);
  }
  const cut = gzipSync(text).toString('base64').slice(0, 4001);
  expect(await gunzipStart({ sleep: async () => {} }, cut, 1000)).toContain('"name":"photos","version":"1.2.0"');
  await expect(gunzip(Uint8Array.of(0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3, 7, 7), async () => {})).rejects.toThrow(
    'damaged',
  );
});

test('shows a manifest as a person would write it', () => {
  const live = {
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    metadata: {
      name: 'photos',
      namespace: 'media',
      uid: '1',
      resourceVersion: '9',
      generation: 3,
      creationTimestamp: '2027-01-01T00:00:00Z',
      managedFields: [],
      annotations: { 'deployment.kubernetes.io/revision': '3' },
    },
    spec: {
      progressDeadlineSeconds: 600,
      revisionHistoryLimit: 3,
      template: {
        metadata: { creationTimestamp: null },
        spec: {
          dnsPolicy: 'ClusterFirst',
          securityContext: {},
          containers: [{ name: 'photos', resources: {}, terminationMessagePath: '/dev/termination-log' }],
        },
      },
    },
    status: { replicas: 1 },
  };
  expect(cleanManifest(live as never)).toEqual({
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    metadata: { name: 'photos', namespace: 'media' },
    spec: { revisionHistoryLimit: 3, template: { metadata: {}, spec: { containers: [{ name: 'photos' }] } } },
  });
});
