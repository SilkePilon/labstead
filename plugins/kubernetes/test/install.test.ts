import type { AppPlan } from '@labstead/sdk';
import { expect, test } from 'vitest';
import { makeManifests } from '../src/install/manifests.ts';

const empty = new Proxy({}, { get: () => [] }) as never;
const plan: AppPlan = {
  id: 'cameras',
  name: 'Cameras',
  services: [
    {
      name: 'cameras',
      image: 'ghcr.io/example/cameras:1.2.3',
      owner: '472:0',
      capabilities: ['NET_ADMIN'],
      sharedMemory: 512 * 2 ** 20,
      network: 'host',
      ports: [{ inside: 5432, inner: true }],
      volumes: [
        { name: 'data', path: '/data' },
        { name: 'movies', path: '/movies', host: '/mnt/movies', readOnly: true },
      ],
    },
  ],
};

test('writes the owner, rights, shared memory and network of a new app', () => {
  const { files } = makeManifests(plan, empty, 'nas');
  const things = files.flatMap((file) => file.things) as Record<string, any>[];
  const { spec } = things.find(({ kind }) => kind === 'Deployment')!.spec.template;
  expect(spec).toMatchObject({
    hostNetwork: true,
    dnsPolicy: 'ClusterFirstWithHostNet',
    securityContext: { fsGroup: 0 },
    nodeSelector: { 'kubernetes.io/hostname': 'nas' },
  });
  expect(spec.securityContext).not.toHaveProperty('runAsUser');
  expect(spec.containers[0]).toMatchObject({
    securityContext: { capabilities: { add: ['NET_ADMIN'] } },
    volumeMounts: [
      { name: 'data', mountPath: '/data' },
      { name: 'movies', mountPath: '/movies', readOnly: true },
      { name: 'shared-memory', mountPath: '/dev/shm' },
    ],
  });
  expect(spec.volumes).toContainEqual({ name: 'shared-memory', emptyDir: { medium: 'Memory', sizeLimit: '512Mi' } });
  const services = things.filter(({ kind }) => kind === 'Service');
  expect(services).toHaveLength(1);
  expect(services[0]!.spec.type).toBeUndefined();
});
