import { conditionOf, ownerOf, type Raw, type Texts, type Thing, timeOf } from '../api/objects.ts';
import { amountOf } from '../api/quantity.ts';
import type {
  Certificate,
  Claim,
  ClassInfo,
  Container,
  CronJob,
  Folder,
  Gateway,
  Ingress,
  Job,
  Node,
  Notice,
  Pod,
  Port,
  Postgres,
  Service,
  Slim,
  StorageClass,
  VirtualMachine,
  Volume,
  Workload,
  WorkloadKind,
} from './types.ts';

const keptMarks =
  /^(argocd\.argoproj\.io\/tracking-id|argocd\.argoproj\.io\/hook|meta\.helm\.sh\/release-name(space)?|gethomepage\.dev\/|labstead\/|helm\.sh\/hook$|kubernetes\.io\/(ingress\.class|config\.source|config\.mirror)|tailscale\.com\/|traefik\.ingress\.kubernetes\.io\/router|nginx\.ingress\.kubernetes\.io\/auth|cert-manager\.io\/|(ingressclass|storageclass)\.kubernetes\.io\/is-default-class|deployment\.kubernetes\.io\/revision|cnpg\.io\/hibernation|objectset\.rio\.cattle\.io\/id)/;
const dull =
  /^(pod-template-hash|controller-revision-hash|pod-template-generation|beta\.kubernetes\.io\/|batch\.kubernetes\.io\/|controller-uid$)/;
const MOST_TEXT = 500;

const pick = (texts: Texts | undefined, keep: (key: string) => boolean): Texts => {
  const kept: Texts = {};
  for (const [key, value] of Object.entries(texts ?? {}))
    if (keep(key)) kept[key] = value.length > MOST_TEXT ? value.slice(0, MOST_TEXT) : value;
  return kept;
};
const short = (text: string | undefined) =>
  text && text.length > MOST_TEXT ? text.slice(0, MOST_TEXT) : text || undefined;

export const slimBase = (thing: Thing): Slim => {
  const { metadata } = thing;
  const owner = ownerOf(metadata);
  return {
    id: metadata.uid,
    space: metadata.namespace ?? '',
    name: metadata.name,
    labels: pick(metadata.labels, (key) => !dull.test(key)),
    marks: pick(metadata.annotations, (key) => keptMarks.test(key)),
    ...(owner
      ? {
          owner: {
            kind: owner.kind,
            name: owner.name,
            uid: owner.uid,
            ...(owner.apiVersion ? { apiVersion: owner.apiVersion } : {}),
          },
        }
      : {}),
    created: timeOf(metadata.creationTimestamp),
  };
};

const portsOf = (ports: Raw[] | undefined): Port[] =>
  (ports ?? [])
    .filter(({ protocol }) => protocol !== 'SCTP')
    .map(({ name, containerPort, port, hostPort, nodePort, protocol }) => ({
      ...(name ? { name } : {}),
      inside: containerPort ?? port,
      ...((hostPort ?? nodePort) ? { outside: hostPort ?? nodePort } : {}),
      protocol: protocol === 'UDP' ? 'udp' : 'tcp',
    }));

function stateOf(status: Raw): Pick<Container, 'state' | 'reason' | 'message' | 'since' | 'exit'> {
  const { running, waiting, terminated } = status?.state ?? {};
  if (running) return { state: 'running', since: timeOf(running.startedAt) };
  if (waiting) return { state: 'waiting', reason: waiting.reason, message: short(waiting.message) };
  if (terminated) {
    const { reason, message, exitCode, finishedAt } = terminated;
    return { state: 'ended', reason, message: short(message), exit: exitCode, since: timeOf(finishedAt) };
  }
  return { state: 'unknown' };
}

const digestOf = (imageId: string | undefined) => /sha256:[0-9a-f]{64}/.exec(imageId ?? '')?.[0];

function mountsOf({ volumeMounts = [] }: Raw, volumes: Raw[]): Container['mounts'] {
  const byName = new Map(volumes.map((volume) => [volume.name, volume]));
  return volumeMounts.flatMap(({ name, mountPath, subPath }: Raw) => {
    const { hostPath, persistentVolumeClaim, nfs } = byName.get(name) ?? {};
    const sub = subPath ? `/${subPath}` : '';
    if (hostPath) return [{ inside: mountPath, outside: `${hostPath.path}${sub}` }];
    if (persistentVolumeClaim) return [{ inside: mountPath, claim: persistentVolumeClaim.claimName }];
    return nfs ? [{ inside: mountPath, outside: `${nfs.server}:${nfs.path}${sub}` }] : [];
  });
}

function containerOf(spec: Raw, status: Raw, devices: string[], volumes: Raw[] = []): Container {
  const { requests, limits } = status?.resources ?? spec.resources ?? {};
  const ended = status?.lastState?.terminated;
  return {
    name: spec.name,
    image: spec.image,
    digest: digestOf(status?.imageID),
    cpu: amountOf(requests?.cpu),
    cpuLimit: amountOf(limits?.cpu),
    memory: amountOf(requests?.memory),
    memoryLimit: amountOf(limits?.memory),
    ports: portsOf(spec.ports),
    devices,
    mounts: mountsOf(spec, volumes),
    ...stateOf(status),
    ready: status?.ready === true,
    restarts: status?.restartCount ?? 0,
    ...(ended
      ? {
          last: {
            reason: ended.reason ?? '',
            message: short(ended.message),
            exit: ended.exitCode,
            startedAt: timeOf(ended.startedAt),
            at: timeOf(ended.finishedAt),
          },
        }
      : {}),
  };
}

const systemFolders =
  /^\/(var\/(lib\/(kubelet|docker|containerd|rancher|cni|calico)|run|log)|run|sys|proc|lib|usr|etc|opt\/cni|dev)(\/|$)|^\/$/;

function foldersOf(spec: Raw): Folder[] {
  const mounts = new Map<string, string>();
  for (const { volumeMounts = [] } of spec.containers ?? [])
    for (const { name, mountPath } of volumeMounts) if (!mounts.has(name)) mounts.set(name, mountPath);
  const folders: Folder[] = [];
  for (const { name, hostPath, nfs } of spec.volumes ?? []) {
    const mount = mounts.get(name) ?? '';
    if (hostPath && !systemFolders.test(hostPath.path)) folders.push({ path: hostPath.path, type: 'folder', mount });
    if (nfs) folders.push({ path: nfs.path, server: nfs.server, type: 'share', mount });
  }
  return folders;
}

const devicesOf = (spec: Raw): string[] =>
  (spec.volumes ?? [])
    .map(({ hostPath }: Raw) => hostPath?.path)
    .filter((path: unknown) => typeof path === 'string' && /^\/dev\/(?!shm)./.test(path));

export const claimsOf = (spec: Raw): string[] =>
  (spec?.volumes ?? []).map(({ persistentVolumeClaim }: Raw) => persistentVolumeClaim?.claimName).filter(Boolean);

export function slimPod(thing: Thing): Pod {
  const { spec = {}, status = {}, metadata } = thing;
  const statuses = new Map<string, Raw>(
    [...(status.containerStatuses ?? []), ...(status.initContainerStatuses ?? [])].map((entry) => [entry.name, entry]),
  );
  const devices = devicesOf(spec);
  const ready = conditionOf(thing, 'Ready');
  const scheduled = conditionOf(thing, 'PodScheduled');
  const containers = (specs: Raw[] | undefined) =>
    (specs ?? []).map((one) => containerOf(one, statuses.get(one.name), devices, spec.volumes));
  const pod: Pod = {
    ...slimBase(thing),
    node: spec.nodeName,
    phase: status.phase ?? 'Pending',
    reason: status.reason,
    message: short(status.message),
    started: timeOf(status.startTime),
    deleting: timeOf(metadata.deletionTimestamp),
    ip: status.podIP,
    hostNetwork: spec.hostNetwork === true,
    ready: ready?.status === 'True',
    readySince: timeOf(ready?.lastTransitionTime),
    unscheduled: scheduled?.status === 'False' ? (short(scheduled.message) ?? scheduled.reason) : undefined,
    containers: containers(spec.containers),
    inits: containers(spec.initContainers),
    claims: claimsOf(spec),
    folders: foldersOf(spec),
  };
  if (pod.phase === 'Succeeded' || pod.phase === 'Failed') {
    const ends = pod.containers.map(({ since }) => since ?? 0);
    pod.ended = Math.max(0, ...ends) || pod.readySince;
  }
  return pod;
}

const talking = /(HOST|URL|URI|ADDR|DSN|SERVER|ENDPOINT|DATABASE|REDIS|BROKER)/i;
function mentionsOf(containers: Raw[]): string[] {
  const found = new Set<string>();
  for (const { env = [] } of containers)
    for (const { name, value } of env) {
      if (typeof value !== 'string' || !talking.test(name)) continue;
      const host = /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^@/\s]*@)?([a-z0-9][a-z0-9-]*)/i.exec(value)?.[1];
      if (host && found.size < 20) found.add(host.toLowerCase());
    }
  return [...found];
}

const wantedOf = (kind: WorkloadKind, thing: Thing): number =>
  kind === 'DaemonSet' ? (thing.status?.desiredNumberScheduled ?? 0) : (thing.spec?.replicas ?? 1);

export const slimWorkload =
  (kind: WorkloadKind) =>
  (thing: Thing): Workload => {
    const { spec = {}, status = {} } = thing;
    const template = spec.template ?? {};
    const progress = conditionOf(thing, 'Progressing');
    return {
      ...slimBase(thing),
      kind,
      ...(template.spec?.nodeSelector?.['labstead/stopped'] ? { stopped: true } : {}),
      podLabels: pick(template.metadata?.labels, (key) => !dull.test(key)),
      selector: spec.selector?.matchLabels ?? {},
      wanted: wantedOf(kind, thing),
      ready: (kind === 'DaemonSet' ? status.numberReady : status.readyReplicas) ?? 0,
      updated: (kind === 'DaemonSet' ? status.updatedNumberScheduled : status.updatedReplicas) ?? 0,
      current: (status.observedGeneration ?? 0) >= (thing.metadata.generation ?? 0),
      stalled: progress?.status === 'False' ? short(progress.message) : undefined,
      containers: (template.spec?.containers ?? []).map(({ name, image }: Raw) => ({ name, image })),
      claims: [
        ...claimsOf(template.spec),
        ...(spec.volumeClaimTemplates ?? []).flatMap(({ metadata }: Raw) =>
          Array.from(
            { length: Math.min(50, spec.replicas ?? 1) },
            (_, index) => `${metadata.name}-${thing.metadata.name}-${index}`,
          ),
        ),
      ],
      mentions: mentionsOf(template.spec?.containers ?? []),
    };
  };

export const slimCronJob = (thing: Thing): CronJob => ({
  ...slimBase(thing),
  schedule: thing.spec?.schedule ?? '',
  zone: thing.spec?.timeZone,
  suspended: thing.spec?.suspend === true,
  lastAt: timeOf(thing.status?.lastScheduleTime),
  podLabels: pick(thing.spec?.jobTemplate?.spec?.template?.metadata?.labels, (key) => !dull.test(key)),
});

export function slimJob(thing: Thing): Job {
  const { spec = {}, status = {}, metadata } = thing;
  const failed = conditionOf(thing, 'Failed');
  const complete = conditionOf(thing, 'Complete');
  const result = failed?.status === 'True' ? 'failed' : complete?.status === 'True' ? 'succeeded' : undefined;
  return {
    ...slimBase(thing),
    started: timeOf(status.startTime),
    ended: timeOf(status.completionTime) ?? (result ? timeOf((failed ?? complete)?.lastTransitionTime) : undefined),
    active: status.active ?? 0,
    result,
    problem: result === 'failed' ? short(failed?.message) : undefined,
    suspended: spec.suspend === true,
    hook: Object.keys(metadata.annotations ?? {}).some(
      (key) => key === 'helm.sh/hook' || key === 'argocd.argoproj.io/hook',
    ),
  };
}

const pressureTypes = new Set(['MemoryPressure', 'DiskPressure', 'PIDPressure', 'NetworkUnavailable']);

export function slimNode(thing: Thing): Node {
  const { spec = {}, status = {} } = thing;
  const info = status.nodeInfo ?? {};
  const ready = conditionOf(thing, 'Ready');
  return {
    ...slimBase(thing),
    marks: pick(thing.metadata.annotations, (key) =>
      /^(labstead\/|k3s\.io\/|rke2\.io\/|kubeadm\.alpha|etcd\.|volumes\.kubernetes\.io|csi\.volume)/.test(key),
    ),
    ready: ready?.status === 'True' ? 'yes' : ready?.status === 'False' ? 'no' : 'unknown',
    since: timeOf(ready?.lastTransitionTime),
    message: short(ready?.message),
    pressures: (status.conditions ?? [])
      .filter(({ type, status: value }: Raw) => pressureTypes.has(type) && value === 'True')
      .map(({ type, lastTransitionTime, message }: Raw) => ({
        type,
        since: timeOf(lastTransitionTime),
        message: short(message),
      })),
    cordoned: spec.unschedulable === true,
    taints: (spec.taints ?? []).map(({ key, value, effect }: Raw) => ({ key, ...(value ? { value } : {}), effect })),
    cores: amountOf(status.capacity?.cpu),
    memory: amountOf(status.capacity?.memory),
    disk: amountOf(status.capacity?.['ephemeral-storage']),
    freeMemory: amountOf(status.allocatable?.memory),
    freeCores: amountOf(status.allocatable?.cpu),
    addresses: status.addresses ?? [],
    machineId: info.machineID ?? '',
    uuid: info.systemUUID ?? '',
    bootId: info.bootID ?? '',
    kernel: info.kernelVersion ?? '',
    system: info.osImage ?? '',
    runtime: info.containerRuntimeVersion ?? '',
    version: info.kubeletVersion ?? '',
    arch: info.architecture ?? '',
    provider: spec.providerID ?? '',
  };
}

const entriesOf = (entries: Raw[] | undefined): string[] =>
  (entries ?? []).map(({ ip, hostname, value }) => ip ?? hostname ?? value).filter(Boolean);

export const slimService = (thing: Thing): Service => ({
  ...slimBase(thing),
  type: thing.spec?.type ?? 'ClusterIP',
  selector: thing.spec?.selector ?? {},
  clusterIp: thing.spec?.clusterIP === 'None' ? undefined : thing.spec?.clusterIP,
  loadBalancerClass: thing.spec?.loadBalancerClass,
  externalName: thing.spec?.externalName,
  entries: entriesOf(thing.status?.loadBalancer?.ingress),
  ports: portsOf(thing.spec?.ports),
});

export const slimIngress = (thing: Thing): Ingress => {
  const { spec = {}, status = {} } = thing;
  const base = slimBase(thing);
  const tls: Raw[] = spec.tls ?? [];
  const backend = (one: Raw) => ({
    service: one?.service?.name,
    port: String(one?.service?.port?.number ?? one?.service?.port?.name ?? ''),
  });
  const rules = (spec.rules ?? []).flatMap(({ host = '', http }: Raw) =>
    (http?.paths ?? []).map(({ path, backend: target }: Raw) => ({ host, path, ...backend(target) })),
  );
  if (rules.length === 0 && spec.defaultBackend) rules.push({ host: '', ...backend(spec.defaultBackend) });
  const hosts = tls.flatMap(({ hosts: names = [] }) => names);
  return {
    ...base,
    source: 'Ingress',
    className: spec.ingressClassName ?? base.marks['kubernetes.io/ingress.class'],
    secure: tls.length === 0 ? 'none' : hosts.length === 0 ? 'all' : hosts,
    secrets: tls.map(({ secretName }) => secretName).filter(Boolean),
    rules,
    parents: [],
    middlewares: [],
    entries: entriesOf(status.loadBalancer?.ingress),
  };
};

const hostsIn = (match: string): string[] =>
  [...match.matchAll(/Host(?:SNI)?\(([^)]*)\)/g)].flatMap(([, list = '']) =>
    [...list.matchAll(/[`"']([^`"']+)[`"']/g)].map(([, host]) => host!),
  );

export const slimIngressRoute = (thing: Thing): Ingress => {
  const { spec = {}, metadata } = thing;
  const entryPoints: string[] = spec.entryPoints ?? [];
  const secure = spec.tls !== undefined || entryPoints.some((name) => /secure|https/i.test(name));
  return {
    ...slimBase(thing),
    source: 'IngressRoute',
    className: 'traefik',
    secure: secure ? 'all' : 'none',
    secrets: spec.tls?.secretName ? [spec.tls.secretName] : [],
    rules: (spec.routes ?? []).flatMap(({ match = '', services = [] }: Raw) => {
      const [service] = services;
      const path = /PathPrefix\([`"']([^`"']+)/.exec(match)?.[1];
      const target =
        service?.kind === 'TraefikService'
          ? {}
          : {
              service: service?.name,
              serviceSpace: service?.namespace ?? metadata.namespace,
              port: String(service?.port ?? ''),
            };
      return hostsIn(match).map((host) => ({ host, path, ...target }));
    }),
    parents: entryPoints,
    middlewares: (spec.routes ?? []).flatMap(({ middlewares = [] }: Raw) =>
      middlewares.map(({ name, namespace }: Raw) => `${namespace ?? metadata.namespace}/${name}`),
    ),
    entries: [],
  };
};

export const slimHttpRoute = (thing: Thing): Ingress => {
  const { spec = {}, metadata } = thing;
  const hosts: string[] = spec.hostnames ?? [''];
  return {
    ...slimBase(thing),
    source: 'HTTPRoute',
    secure: 'none',
    secrets: [],
    rules: (spec.rules ?? []).flatMap(({ matches = [], backendRefs = [] }: Raw) => {
      const [service] = backendRefs;
      const path = matches[0]?.path?.value;
      return hosts.map((host) => ({
        host,
        path,
        service: service?.name,
        serviceSpace: service?.namespace ?? metadata.namespace,
        port: String(service?.port ?? ''),
      }));
    }),
    parents: (spec.parentRefs ?? []).map(
      ({ name, namespace, sectionName }: Raw) =>
        `${namespace ?? metadata.namespace}/${name}${sectionName ? `/${sectionName}` : ''}`,
    ),
    middlewares: [],
    entries: [],
  };
};

export const slimGateway = (thing: Thing): Gateway => ({
  ...slimBase(thing),
  className: thing.spec?.gatewayClassName ?? '',
  listeners: (thing.spec?.listeners ?? []).map(({ name, protocol, port, hostname, tls }: Raw) => ({
    name,
    protocol,
    port,
    ...(hostname ? { hostname } : {}),
    secrets: (tls?.certificateRefs ?? []).map((one: Raw) => one.name),
  })),
  entries: entriesOf(thing.status?.addresses),
});

export const slimClaim = (thing: Thing): Claim => {
  const resizing = (thing.status?.conditions ?? []).find(({ type }: Raw) => /Resiz/.test(type));
  return {
    ...slimBase(thing),
    phase: thing.status?.phase ?? 'Pending',
    size: amountOf(thing.status?.capacity?.storage),
    asked: amountOf(thing.spec?.resources?.requests?.storage),
    className: thing.spec?.storageClassName,
    volume: thing.spec?.volumeName,
    modes: thing.spec?.accessModes ?? [],
    resizing: resizing ? (short(resizing.message) ?? resizing.type) : undefined,
  };
};

const shareDriver = /(nfs|smb|cifs)/;
function sourceOf(spec: Raw): Volume['source'] {
  const { nfs, hostPath, local, csi } = spec;
  if (nfs) return { type: 'share', server: nfs.server, path: nfs.path };
  if (hostPath ?? local) return { type: 'folder', path: (hostPath ?? local).path };
  if (csi) {
    const { driver, volumeAttributes = {}, volumeHandle } = csi;
    const server = volumeAttributes.server ?? /^\/\/([^/]+)/.exec(volumeAttributes.source ?? '')?.[1];
    return {
      type: shareDriver.test(driver) ? 'share' : 'driver',
      driver,
      handle: volumeHandle,
      ...(server ? { server } : {}),
      ...((volumeAttributes.share ?? volumeAttributes.source)
        ? { path: volumeAttributes.share ?? volumeAttributes.source }
        : {}),
    };
  }
  return { type: 'disk' };
}

const nodesOf = (spec: Raw): string[] | undefined =>
  (spec.nodeAffinity?.required?.nodeSelectorTerms ?? [])
    .flatMap(({ matchExpressions = [] }: Raw) => matchExpressions)
    .find(({ key, operator }: Raw) => key === 'kubernetes.io/hostname' && operator === 'In')?.values;

export const slimVolume = (thing: Thing): Volume => {
  const { spec = {}, status = {} } = thing;
  const claim = spec.claimRef;
  return {
    ...slimBase(thing),
    phase: status.phase ?? '',
    size: amountOf(spec.capacity?.storage),
    className: spec.storageClassName,
    policy: spec.persistentVolumeReclaimPolicy,
    claim: claim ? { space: claim.namespace, name: claim.name, uid: claim.uid } : undefined,
    source: sourceOf(spec),
    since: timeOf(status.lastPhaseTransitionTime),
    nodes: nodesOf(spec),
  };
};

export const slimStorageClass = (thing: Thing): StorageClass => ({
  ...slimBase(thing),
  provisioner: thing.provisioner,
  grows: thing.allowVolumeExpansion === true,
  standard: thing.metadata.annotations?.['storageclass.kubernetes.io/is-default-class'] === 'true',
  waits: thing.volumeBindingMode === 'WaitForFirstConsumer',
});

export const slimIngressClass = (thing: Thing): ClassInfo => ({
  ...slimBase(thing),
  controller: thing.spec?.controller ?? '',
  standard: thing.metadata.annotations?.['ingressclass.kubernetes.io/is-default-class'] === 'true',
});

export const slimCertificate = (thing: Thing): Certificate => {
  const ready = conditionOf(thing, 'Ready');
  const issuing = conditionOf(thing, 'Issuing');
  return {
    ...slimBase(thing),
    hosts: [...new Set<string>([thing.spec?.commonName, ...(thing.spec?.dnsNames ?? [])].filter(Boolean))],
    secret: thing.spec?.secretName ?? '',
    issuer: thing.spec?.issuerRef?.name ?? '',
    expires: timeOf(thing.status?.notAfter),
    issued: timeOf(thing.status?.notBefore),
    ready: ready?.status === 'True',
    message: short(ready?.message),
    changed: timeOf(ready?.lastTransitionTime),
    failed: timeOf(thing.status?.lastFailureTime),
    failure: issuing?.status === 'False' ? short(issuing.message) : undefined,
  };
};

export const slimNotice = (thing: Thing): Notice => {
  const on = thing.involvedObject ?? {};
  const last =
    timeOf(thing.series?.lastObservedTime) ??
    timeOf(thing.lastTimestamp) ??
    timeOf(thing.eventTime) ??
    timeOf(thing.metadata.creationTimestamp) ??
    0;
  return {
    id: thing.metadata.uid,
    space: thing.metadata.namespace ?? '',
    name: thing.metadata.name,
    labels: {},
    marks: {},
    reason: thing.reason ?? '',
    message: short(thing.message) ?? '',
    on: { kind: on.kind ?? '', space: on.namespace ?? '', name: on.name ?? '', uid: on.uid ?? '' },
    first: timeOf(thing.firstTimestamp) ?? timeOf(thing.eventTime),
    last,
    count: thing.series?.count ?? thing.count ?? 1,
  };
};

export const slimPostgres = (thing: Thing): Postgres => ({
  ...slimBase(thing),
  wanted: thing.spec?.instances ?? 1,
  ready: thing.status?.readyInstances ?? 0,
  phase: thing.status?.phase ?? '',
  image: thing.status?.image ?? thing.spec?.imageName,
  hibernated: thing.metadata.annotations?.['cnpg.io/hibernation'] === 'on',
});

export const slimMachine = (thing: Thing): VirtualMachine => ({
  ...slimBase(thing),
  status: thing.status?.printableStatus ?? '',
  running: thing.spec?.running === true || ['Always', 'RerunOnFailure'].includes(thing.spec?.runStrategy),
});
