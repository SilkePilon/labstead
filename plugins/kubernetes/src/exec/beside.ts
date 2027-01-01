import { HostError, type RunChunk, type RunOptions } from '@labstead/sdk';
import { type AnyLab, clear, explain, find, listAll, maybe, read } from '../api/client.ts';
import type { Owner, Raw, Thing } from '../api/objects.ts';
import { pathOf, resources } from '../api/resources.ts';
import { digest } from '../digest.ts';
import { theCluster } from '../live/cluster.ts';
import { slimPod } from '../live/slim.ts';
import type { Pod } from '../live/types.ts';
import type { Unit } from '../read/units.ts';
import { isStuck, problemOf } from '../read/words.ts';
import { localId, runningPodFor, type Target } from '../target.ts';
import { execText, type Place } from './exec.ts';
import { assign } from './quote.ts';

const HOURS_12 = 43_200;
const START_LIMIT = 900_000;
const PATIENCE = 60_000;
const TOOL = { 'app.kubernetes.io/name': 'labstead', 'app.kubernetes.io/component': 'beside' };
const PART = 'labstead/part';
const OWNER = 'labstead/of';
const NAME = 'labstead/name';
const CONTAINER = 'beside';
const asleep = `trap 'exit 0' TERM INT; sleep ${HOURS_12} & wait`;

interface Named {
  item: Target;
  name: string;
}
const mark = (text: string) => digest(text).slice(0, 20);
const selecting = (labels: Record<string, string>) =>
  Object.entries({ ...TOOL, ...labels })
    .map((pair) => pair.join('='))
    .join(',');
const spaceOf = (lab: AnyLab, item: Target) => localId(lab, item).split('/')[0]!;
const marksOf = (lab: AnyLab, { item, name }: Named) => ({ [PART]: mark(localId(lab, item)), [NAME]: mark(name) });

function ownerOf({ kind, space, name }: Unit, pod: Pod): Owner | undefined {
  const { deployments, statefulSets, daemonSets } = theCluster().reflectors;
  const workload = [...deployments.all, ...statefulSets.all, ...daemonSets.all].find(
    (one) => one.kind === kind && one.space === space && one.name === name,
  );
  return workload ? { apiVersion: 'apps/v1', kind: workload.kind, name, uid: workload.id } : pod.owner;
}

export function podBeside(live: Thing, container: string, image: string): Raw {
  const spec: Raw = live.spec ?? {};
  const part = (spec.containers ?? []).find(({ name }: Raw) => name === container) ?? {};
  const isToken = ({ name }: { name: string }) => name.startsWith('kube-api-access-');
  const mounts = (part.volumeMounts ?? []).filter((one: Raw) => !isToken(one));
  const used = new Set([...mounts, ...(part.volumeDevices ?? [])].map(({ name }: Raw) => name));
  const { memory } = part.resources?.limits ?? {};
  const kept = ['securityContext', 'imagePullSecrets', 'serviceAccountName', 'runtimeClassName', 'hostNetwork'];
  return {
    ...Object.fromEntries(kept.filter((key) => spec[key] !== undefined).map((key) => [key, spec[key]])),
    nodeName: spec.nodeName,
    restartPolicy: 'Never',
    activeDeadlineSeconds: HOURS_12,
    terminationGracePeriodSeconds: 5,
    automountServiceAccountToken: false,
    enableServiceLinks: false,
    tolerations: [{ operator: 'Exists' }],
    containers: [
      {
        name: CONTAINER,
        image,
        command: ['sh', '-c', asleep],
        ...(part.env ? { env: part.env } : {}),
        ...(part.envFrom ? { envFrom: part.envFrom } : {}),
        ...(part.securityContext ? { securityContext: part.securityContext } : {}),
        ...(part.volumeDevices ? { volumeDevices: part.volumeDevices } : {}),
        volumeMounts: mounts,
        resources: { requests: { cpu: '10m', memory: '16Mi' }, ...(memory ? { limits: { memory } } : {}) },
      },
    ],
    volumes: (spec.volumes ?? []).filter(({ name }: Raw) => used.has(name)),
  };
}

async function removeAll(lab: AnyLab, space: string, labels: Record<string, string>): Promise<void> {
  const pods = await clear(listAll(lab, resources.pods, { space, labels: selecting(labels) }));
  for (const { metadata } of pods) await clear(maybe(lab.delete(pathOf(resources.pods, space, metadata.name))));
  for (const { metadata } of pods)
    for (let turn = 0; turn < 60; turn++) {
      const left = await find(lab, resources.pods, space, metadata.name);
      if (!left || left.metadata.uid !== metadata.uid) break;
      await lab.sleep(500);
    }
}

async function waitRunning(lab: AnyLab, space: string, name: string): Promise<void> {
  const startedAt = Date.now();
  let badSince: number | undefined;
  while (Date.now() - startedAt < START_LIMIT) {
    const pod = slimPod(await read(lab, resources.pods, space, name));
    if (pod.phase === 'Running' && pod.containers.some(({ state }) => state === 'running')) return;
    const now = Date.now();
    const problem = isStuck(pod) ? (problemOf(pod, now) ?? pod.message ?? 'It was refused by the machine') : undefined;
    badSince = problem ? (badSince ?? now) : undefined;
    if (problem && (pod.phase === 'Failed' || now - badSince! > PATIENCE))
      throw new HostError('service', `The pod beside the app does not start. ${problem}`);
    await lab.sleep(1000);
  }
  throw new HostError('timeout', 'The pod beside the app does not start. Its volume may allow only one pod');
}

async function start(lab: AnyLab, { item, name, image }: Named & { image: string }): Promise<{ host: string }> {
  const { unit, pod, container } = await runningPodFor(lab, item);
  const live = await read(lab, resources.pods, pod.space, pod.name);
  const host: string | undefined = live.status?.podIP ?? pod.ip;
  if (!host) throw new HostError('service', `${item.name} has no address yet`);
  const of = { [OWNER]: mark(unit.key), [NAME]: mark(name) };
  await removeAll(lab, pod.space, of);
  const owner = ownerOf(unit, pod);
  const podName = `labstead-beside-${crypto.randomUUID().slice(0, 8)}`;
  const body = {
    apiVersion: 'v1',
    kind: 'Pod',
    metadata: {
      name: podName,
      namespace: pod.space,
      labels: { ...TOOL, ...of, ...marksOf(lab, { item, name }) },
      ...(owner?.apiVersion
        ? { ownerReferences: [{ apiVersion: owner.apiVersion, kind: owner.kind, name: owner.name, uid: owner.uid }] }
        : {}),
    },
    spec: podBeside(live, container, image),
  };
  await clear(lab.post(pathOf(resources.pods, pod.space), body));
  try {
    await waitRunning(lab, pod.space, podName);
  } catch (error) {
    await lab.delete(pathOf(resources.pods, pod.space, podName)).catch(() => {});
    throw explain(error);
  }
  return { host };
}

async function placeFor(lab: AnyLab, named: Named): Promise<Place> {
  const space = spaceOf(lab, named.item);
  const pods = await clear(listAll(lab, resources.pods, { space, labels: selecting(marksOf(lab, named)) }));
  const running = pods.find(({ metadata, status }) => status?.phase === 'Running' && !metadata.deletionTimestamp);
  if (!running) throw new HostError('missing', `Nothing named ${named.name} runs beside ${named.item.name}`);
  return { space, pod: running.metadata.name, container: CONTAINER };
}

export const beside = {
  on: ['part'],
  start,
  async *run(
    lab: AnyLab,
    { command, options, ...named }: Named & { command: string; options: RunOptions },
  ): AsyncGenerator<RunChunk> {
    const place = await placeFor(lab, named);
    yield* execText(lab, place, ['sh', '-c', `${assign(options?.env)}${command}`], options);
  },
  stop: (lab: AnyLab, named: Named): Promise<void> => removeAll(lab, spaceOf(lab, named.item), marksOf(lab, named)),
};
