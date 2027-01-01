import { describe, expect, test } from 'vitest';
import type { Container, Pod } from '../src/live/types.ts';
import { endProblem, isHelper, parseImage, problemOf, scheduleProblem, titleOf, versionOf } from '../src/read/words.ts';

const now = Date.parse('2027-01-01T12:00:00Z');
const container = (more: Partial<Container>): Container => ({
  name: 'main',
  image: 'app:1',
  ports: [],
  devices: [],
  mounts: [],
  state: 'waiting',
  ready: false,
  restarts: 0,
  ...more,
});
const pod = (more: Partial<Pod>): Pod => ({
  id: '1',
  space: 'a',
  name: 'app-1',
  labels: {},
  marks: {},
  phase: 'Pending',
  hostNetwork: false,
  ready: false,
  containers: [],
  inits: [],
  claims: [],
  folders: [],
  created: now,
  ...more,
});
const waiting = (reason: string, message = '', more: Partial<Container> = {}) =>
  problemOf(pod({ containers: [container({ reason, message, ...more })] }), now);

describe('names and versions', () => {
  test.each([
    ['nginx', { name: 'nginx', base: 'nginx' }],
    [
      'registry.home.example:5000/team/app:2.1',
      { name: 'registry.home.example:5000/team/app', base: 'app', tag: '2.1' },
    ],
    ['ghcr.io/a/b@sha256:12', { name: 'ghcr.io/a/b', digest: 'sha256:12' }],
  ])('reads the image %s', (image, parts) => expect(parseImage(image)).toMatchObject(parts));

  test.each([
    ['18-alpine', '18'],
    ['v1.11.0', 'v1.11.0'],
    ['RELEASE.2025-09-07T16-13-09Z', undefined],
    ['2026.12.4', '2026.12.4'],
    ['17.2-bookworm', '17.2'],
    ['version-4.6.1.1', '4.6.1.1'],
    ['latest', undefined],
    ['1.2.3-rc1', '1.2.3-rc1'],
    ['v2.3.1-rootless', 'v2.3.1'],
  ])('reads the version in %s', (tag, version) => expect(versionOf(tag)).toBe(version));

  test('writes names as people do', () => {
    expect(['it-tools', 'homeassistant', 'photo-db', 'PiHole'].map(titleOf)).toEqual([
      'IT Tools',
      'Homeassistant',
      'Photo DB',
      'PiHole',
    ]);
  });

  test('knows databases and caches', () => {
    expect(isHelper('public.ecr.aws/docker/library/postgres:18', 'db')).toBe(true);
    expect(isHelper('tensorchord/pgvecto-rs:pg16', 'x')).toBe(true);
    expect(isHelper('ghcr.io/immich-app/immich-server:v2', 'server')).toBe(false);
    expect(isHelper('louislam/uptime-kuma:2', 'uptime-kuma')).toBe(false);
  });
});

describe('problems in simple words', () => {
  test.each([
    ['ErrImagePull', 'rpc error: code = NotFound desc = failed to pull: docker.io/x:9: not found', 'Image not found'],
    [
      'ImagePullBackOff',
      'Back-off pulling image "x": ErrImagePull: 429 Too Many Requests',
      'Download limit of the registry reached',
    ],
    ['ErrImagePull', 'failed to authorize: failed to fetch oauth token: 401 Unauthorized', 'No access to the image'],
    ['ErrImagePull', 'no match for platform in manifest: not found', 'No image for this processor'],
    ['ErrImagePull', 'dial tcp: lookup registry.home.example: no such host', 'Registry not reachable'],
    ['CreateContainerConfigError', 'secret "photos-db" not found', 'Secret photos-db not found'],
    [
      'CreateContainerConfigError',
      "couldn't find key password in Secret photos/photos-db",
      'Key password not found in photos-db',
    ],
    ['InvalidImageName', '', 'Image name not valid'],
  ])('%s: %s', (reason, message, problem) => expect(waiting(reason, message)).toBe(problem));

  test('uses the last end for a crash loop', () => {
    expect(waiting('CrashLoopBackOff', '', { last: { reason: 'OOMKilled', exit: 137 } })).toBe('Out of memory');
    expect(waiting('CrashLoopBackOff', '', { last: { reason: 'Error', exit: 3 } })).toBe('Stopped with code 3');
    expect(endProblem('Unknown', 255)).toBe('Machine restarted');
    expect(endProblem('Completed', 0)).toBe('Stopped by itself');
  });

  test.each([
    [
      '0/3 nodes are available: 3 Insufficient memory. preemption: 0/3 nodes are available: 3 No preemption victims found',
      'Not enough memory on any machine',
    ],
    [
      '0/3 nodes are available: 1 Insufficient cpu, 2 node(s) had untolerated taint {dedicated: gpu}',
      'Not enough CPU on any machine',
    ],
    ["0/3 nodes are available: 3 node(s) didn't match Pod's node affinity/selector", 'No machine matches'],
    ['0/3 nodes are available: 3 Insufficient nvidia.com/gpu', 'No free GPU on any machine'],
    ['0/3 nodes are available: 3 Insufficient squat.ai/zigbee', 'No free zigbee on any machine'],
    [
      '0/3 nodes are available: 2 node(s) had volume node affinity conflict, 1 node(s) were unschedulable',
      'Volume is on another machine',
    ],
    ['persistentvolumeclaim "photos" not found', 'Volume not found'],
    ['0/1 nodes are available: 1 node(s) were unschedulable', 'Scheduling is paused on every machine'],
  ])('%s', (message, problem) => expect(scheduleProblem(message)).toBe(problem));

  test('says nothing while a pod starts, and something when it takes too long', () => {
    expect(waiting('ContainerCreating')).toBeUndefined();
    const old = pod({ created: now - 3_600_000, containers: [container({ reason: 'ContainerCreating' })] });
    expect(problemOf(old, now)).toBe('Waits for a volume or the network');
    expect(problemOf(pod({ phase: 'Running', node: 'nas' }), now, new Set(['nas']))).toBe('Machine offline');
    expect(problemOf(pod({ reason: 'Evicted', message: 'The node was low on resource: memory.' }), now)).toBe(
      'Evicted, memory of the machine was full',
    );
  });
});
