import { exposure, HostError, part as partKind, type Reach, type SetupAnswer, type Variable } from '@labstead/sdk';
import { type AnyLab, find } from '../api/client.ts';
import type { Raw } from '../api/objects.ts';
import { amountOf } from '../api/quantity.ts';
import { resources } from '../api/resources.ts';
import { theView } from '../collect.ts';
import { theCluster } from '../live/cluster.ts';
import type { Node } from '../live/types.ts';
import { looksSecret } from '../read/secret.ts';
import type { Target } from '../target.ts';
import { autoscaled, type Context, contextFor } from './context.ts';
import { placesFor, waitOf } from './fields.ts';
import { containersOf, isMade } from './manifest.ts';
import { reachClasses } from './reach.ts';
import { releaseOf } from './release.ts';

export function variablesIn(container: Raw, given: ReadonlyMap<string, string>): Variable[] {
  const shown = new Map<string, Variable>();
  for (const { name, value = '', valueFrom } of container?.env ?? []) {
    const { secretKeyRef, configMapKeyRef, fieldRef, resourceFieldRef } = valueFrom ?? {};
    if (secretKeyRef) shown.set(name, { name, secret: `${secretKeyRef.name}, ${secretKeyRef.key}` });
    else if (configMapKeyRef) shown.set(name, { name, value: given.get(name) ?? '' });
    else if (fieldRef ?? resourceFieldRef)
      shown.set(name, { name, secret: `Pod, ${(fieldRef?.fieldPath ?? resourceFieldRef.resource) as string}` });
    else shown.set(name, looksSecret(name, value) ? { name, secret: 'Manifest' } : { name, value });
  }
  return [...shown.values()];
}

const reserved = (node: Node): number =>
  theCluster()
    .reflectors.pods.all.filter((pod) => pod.node === node.name && pod.phase !== 'Succeeded' && pod.phase !== 'Failed')
    .flatMap(({ containers }) => containers)
    .reduce((total, { memory = 0 }) => total + memory, 0);

const toleratesAll = (pod: Raw, { taints }: Node) =>
  taints
    .filter(({ effect, key }) => effect !== 'PreferNoSchedule' && key !== 'node.kubernetes.io/unschedulable')
    .every(({ key, value }) =>
      (pod?.tolerations ?? []).some(
        (one: Raw) =>
          (one.operator === 'Exists' && (!one.key || one.key === key)) ||
          (one.key === key && (one.value ?? '') === (value ?? '')),
      ),
    );

async function machineLocks(
  lab: AnyLab,
  { unit, thing, group }: Context,
  wanted: number,
): Promise<Record<string, string>> {
  const locks: Record<string, string> = {};
  const { nodes, claims, volumes } = theCluster().snapshot;
  const pod = thing?.spec?.template?.spec;
  const here = new Set(unit.pods.map(({ node }) => node));
  const parts = await lab.items(partKind, {}).catch(() => []);
  const ids = new Set(unit.pods.map(({ space, name }) => `${space}/${name}`));
  const archs = parts
    .filter((part) => ids.has(part.from?.[0]?.id ?? part.id) || part.app === group.id)
    .find((part) => part.archs?.length)?.archs;
  const device = (pod?.volumes ?? [])
    .map(({ hostPath }: Raw) => hostPath?.path as string | undefined)
    .find((path: string | undefined) => path && /^\/dev\/(serial|tty|bus\/usb|dri)/.test(path));
  const bound = claims
    .filter(({ space, name }) => space === unit.space && unit.claims.includes(name))
    .map(({ volume }) => volumes.find((one) => one.name === volume));
  const fixed = bound.find((volume) => volume?.nodes !== undefined);
  for (const node of nodes) {
    if (node.ready !== 'yes') locks[node.name] = 'Offline';
    else if (archs && !archs.includes(node.arch)) locks[node.name] = `No ${node.arch} image`;
    else if (fixed && !fixed.nodes!.includes(node.labels['kubernetes.io/hostname'] ?? node.name))
      locks[node.name] = `Its volume is on ${fixed.nodes![0]}`;
    else if (device && here.size > 0 && !here.has(node.name))
      locks[node.name] = device.includes('dri')
        ? 'No graphics device seen'
        : 'The device is plugged into another machine';
    else if (pod && !toleratesAll(pod, node)) locks[node.name] = 'Does not accept apps';
    else if (!here.has(node.name) && node.freeMemory !== undefined && node.freeMemory - reserved(node) < wanted)
      locks[node.name] = 'Not enough memory';
  }
  return locks;
}

export async function readSetup(lab: AnyLab, { item }: { item: Target }): Promise<SetupAnswer> {
  const context = await contextFor(lab, item);
  const { group, unit, thing, given, places, origin } = context;
  if (!thing)
    throw new HostError(
      'input',
      `${item.name} is ${unit.kind === 'VirtualMachine' ? 'a virtual machine' : 'made by an operator'} and has no settings here`,
    );
  const container = containersOf(thing).find(({ name }) => name === context.container) ?? {};
  const pod = thing.spec.template.spec;
  const { limits = {}, requests = {} } = container.resources ?? {};
  const { snapshot } = theCluster();
  const classes = new Map(snapshot.storageClasses.map((one) => [one.name, one]));
  const mounts = new Map<string, string>(
    (container.volumeMounts ?? []).map(({ name, mountPath }: Raw) => [name, mountPath]),
  );
  const claims = unit.claims
    .map((name) => snapshot.claims.find((one) => one.space === unit.space && one.name === name))
    .filter((claim) => claim !== undefined);
  const pathFor = (claim: string) => {
    const volume =
      (pod.volumes ?? []).find(({ persistentVolumeClaim }: Raw) => persistentVolumeClaim?.claimName === claim)?.name ??
      (thing.spec.volumeClaimTemplates ?? []).find(({ metadata }: Raw) => claim.startsWith(`${metadata.name}-`))
        ?.metadata.name;
    return mounts.get(volume) ?? '';
  };
  const routes = theView()
    .read(['route'])
    .route.filter(({ app, id }) => app === group.id && !id.startsWith('Service/'));
  const reach: Reach | undefined = routes.length === 0 ? 'local' : exposure(routes);
  const memory = amountOf(requests.memory);
  const release = await releaseOf(lab, context);

  const locks: NonNullable<SetupAnswer['locks']> = { restart: 'The cluster always starts it again' };
  const made = isMade(thing);
  const shared = claims.length > 0 && claims.every(({ modes }) => modes.includes('ReadWriteMany'));
  if (unit.kind === 'DaemonSet') {
    locks.replicas = 'Runs once on every machine';
  } else if (claims.length > 0 && !shared && unit.kind === 'Deployment')
    locks.replicas = 'Its volume allows one writer';
  else if (await autoscaled(lab, unit)) locks.replicas = 'Set by the autoscaler';
  if (!container.livenessProbe && !container.readinessProbe) locks.wait = 'The app has no health check';
  if (claims.length > 0 && !claims.some(({ className }) => classes.get(className ?? '')?.grows))
    locks.storage = `Volumes of ${claims[0]!.className ?? 'this cluster'} cannot be expanded`;
  else if (unit.kind === 'StatefulSet' && origin && (thing.spec.volumeClaimTemplates ?? []).length > 0)
    locks.storage = 'A StatefulSet in git keeps its first volume size';
  const ways = reachClasses();
  if (routes.length === 0) locks.reach = 'The app has no address';
  else if (Object.keys(ways).length < 2) locks.reach = 'The cluster has only one way in';
  if (!container.env?.length && (container.envFrom ?? []).length > 0)
    locks.variables = 'All variables come from one secret or ConfigMap';
  const packaged =
    group.release && !origin
      ? await find(lab, resources.helmCharts, 'kube-system', group.release.name).catch(() => undefined)
      : undefined;
  if (group.bundled) Object.assign(locks, everything(`Part of ${group.name}`));
  else if (packaged) Object.assign(locks, everything(`Set by the HelmChart ${packaged.metadata.name}`));
  else if (made) Object.assign(locks, everything(`Managed by ${made}`));
  if (release && !release.canChange)
    locks.chart = 'The chart repository is not known. Enter it in the settings of the Kubernetes plugin';

  const wanted = memory ?? 0;
  const answer: SetupAnswer = {
    setup: {
      image: container.image,
      ...(release ? { chart: release.version } : {}),
      memory: amountOf(limits.memory) ?? null,
      reserved: memory ?? null,
      cpu: amountOf(limits.cpu) ?? null,
      wait: waitOf(container),
      replicas: unit.kind === 'DaemonSet' ? unit.wanted : (thing.spec.replicas ?? 1),
      restart: 'always',
      reach,
      machines: placesFor(pod, places),
      storage: claims.map(({ space, name, size, asked, className }) => ({
        id: `${space}/${name}`,
        name,
        path: pathFor(name),
        size: size ?? asked,
        grows: classes.get(className ?? '')?.grows ?? false,
      })),
      variables: variablesIn(container, given),
    },
    locks,
    machineLocks: await machineLocks(lab, context, wanted),
    restarts: ['image', 'chart', 'memory', 'reserved', 'cpu', 'wait', 'machines', 'variables'],
  };
  return answer;
}

const everything = (reason: string) => ({
  image: reason,
  chart: reason,
  memory: reason,
  reserved: reason,
  cpu: reason,
  wait: reason,
  replicas: reason,
  machines: reason,
  storage: reason,
  variables: reason,
  reach: reason,
});

export async function reveal(lab: AnyLab, { item, name }: { item: Target; name: string }): Promise<string> {
  const { given } = await contextFor(lab, item);
  const value = given.get(name);
  if (value === undefined)
    throw new HostError('denied', `The value of ${name} cannot be read. The account may not read secrets`);
  return value;
}
