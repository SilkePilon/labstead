import type { Container, Pod } from '../live/types.ts';

const known: Record<string, string> = {
  api: 'API',
  db: 'DB',
  dns: 'DNS',
  ui: 'UI',
  vpn: 'VPN',
  it: 'IT',
  ai: 'AI',
  s3: 'S3',
  nfs: 'NFS',
  csi: 'CSI',
  smb: 'SMB',
  iscsi: 'iSCSI',
  ssh: 'SSH',
  sso: 'SSO',
  oidc: 'OIDC',
  ldap: 'LDAP',
  mqtt: 'MQTT',
  nas: 'NAS',
  gpu: 'GPU',
  cpu: 'CPU',
  pdf: 'PDF',
  rss: 'RSS',
  tv: 'TV',
  ha: 'HA',
};

export function titleOf(name: string): string {
  if (/[A-Z\s]/.test(name)) return name;
  return name
    .split(/[-_.]+/)
    .filter(Boolean)
    .map((word) => known[word] ?? word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export interface Image {
  full: string;
  name: string;
  base: string;
  tag?: string;
  digest?: string;
}
export function parseImage(image: string): Image {
  const [plain = '', digest] = image.split('@');
  const colon = plain.lastIndexOf(':');
  const tagged = colon > plain.lastIndexOf('/');
  const name = tagged ? plain.slice(0, colon) : plain;
  const tag = tagged ? plain.slice(colon + 1) : undefined;
  return {
    full: image,
    name,
    base: name.slice(name.lastIndexOf('/') + 1),
    ...(tag ? { tag } : {}),
    ...(digest ? { digest } : {}),
  };
}

const flavor =
  /[-_.](alpine|slim|debian|ubuntu|bookworm|bullseye|trixie|noble|jammy|distroless|rootless|scratch|ubi\d*|glibc|musl|linux|amd64|arm64|apache|fpm|unprivileged|community|ce)[\w.]*$/i;
export function versionOf(tag: string | undefined): string | undefined {
  if (!tag) return undefined;
  let plain = tag;
  for (let before = ''; before !== plain; ) {
    before = plain;
    plain = plain.replace(flavor, '');
  }
  const [found] = /v?\d+(\.\d+)+[\w.+-]*|^v?\d+$/.exec(plain) ?? [];
  return found;
}

const helpers =
  /(^|[-_/])(postgres(ql)?|postgis|pgvecto(-)?rs|pgvector|mysql|mariadb|mongo(db)?|redis|valkey|dragonfly|keydb|memcached|rabbitmq|nats|elasticsearch|opensearch|meilisearch|typesense|clickhouse|influxdb|minio|qdrant|zookeeper|kafka|etcd|db|database|cache|browserless|chrome|gotenberg|tika)([-_]?(server|stack|master|primary|replicas?|node|alpine|\d+))*$/i;
export const isHelper = (image: string, name: string): boolean =>
  helpers.test(parseImage(image).name) || helpers.test(name);

export const imageProblem = (message: string): string => {
  if (/no match for platform|exec format/i.test(message)) return 'No image for this processor';
  if (/not ?found|manifest unknown|does not exist|name unknown/i.test(message) && !/no such host/i.test(message))
    return 'Image not found';
  if (/429|too ?many ?requests|rate limit/i.test(message)) return 'Download limit of the registry reached';
  if (/unauthori[sz]ed|denied|forbidden|401|403|authentication required/i.test(message))
    return 'No access to the image';
  if (/no such host|timeout|refused|unreachable|EOF|deadline|i\/o|TLS|certificate/i.test(message))
    return 'Registry not reachable';
  return 'Image cannot be downloaded';
};

const configProblem = (message: string): string => {
  const [, kind, name] = /(secret|configmap) "([^"]+)" not found/i.exec(message) ?? [];
  if (kind && name)
    return `${kind.toLowerCase() === 'secret' ? 'Secret' : 'ConfigMap'} ${name.split('/').pop()} not found`;
  const [, key, where] = /couldn't find key (\S+) in (?:Secret|ConfigMap) (\S+)/.exec(message) ?? [];
  if (key && where) return `Key ${key} not found in ${where.split('/').pop()}`;
  return /runAsNonRoot/.test(message) ? 'Image runs as root, which is not allowed' : 'Wrong configuration';
};

export function endProblem(reason: string | undefined, exit: number | undefined): string | undefined {
  if (reason === 'OOMKilled') return 'Out of memory';
  if (reason === 'Error' || reason === 'Completed' || !reason) {
    if (exit === undefined) return undefined;
    if (exit === 0) return 'Stopped by itself';
    if (exit === 126 || exit === 127) return 'Command not found';
    if (exit === 137) return 'Killed';
    if (exit === 139) return 'Crashed with a memory error';
    if (exit === 143) return 'Stopped from outside';
    return `Stopped with code ${exit}`;
  }
  if (reason === 'ContainerCannotRun' || reason === 'StartError')
    return exit === 127 || exit === 128 ? 'Command not found' : 'Container cannot start';
  if (reason === 'Unknown' || reason === 'ContainerStatusUnknown') return 'Machine restarted';
  if (reason === 'DeadlineExceeded') return 'Time limit reached';
  return titleCase(reason);
}

const titleCase = (reason: string) => {
  const words = reason.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

function waitProblem({ reason = '', message = '', last }: Container): string | undefined {
  switch (reason) {
    case 'ContainerCreating':
    case 'PodInitializing':
      return undefined;
    case 'ErrImagePull':
    case 'ImagePullBackOff':
    case 'ImageInspectError':
    case 'RegistryUnavailable':
      return imageProblem(message);
    case 'InvalidImageName':
      return 'Image name not valid';
    case 'ErrImageNeverPull':
      return 'Image missing on the machine';
    case 'CreateContainerConfigError':
      return configProblem(message);
    case 'CrashLoopBackOff':
      return endProblem(last?.reason, last?.exit) ?? 'Stops after every start';
    case 'CreateContainerError':
    case 'RunContainerError':
      return /no such file|not found in \$PATH/.test(message) ? 'Command not found' : 'Container cannot start';
    default:
      return reason ? titleCase(reason) : undefined;
  }
}

export function scheduleProblem(message: string): string {
  const plain = message.replace(/preemption:.*/s, '');
  const has = (text: RegExp) => text.test(plain);
  if (has(/persistentvolumeclaim "[^"]+" not found/)) return 'Volume not found';
  if (has(/unbound immediate PersistentVolumeClaims|PersistentVolumeClaim.*not bound|binding volumes/i))
    return 'Volume is not ready';
  if (has(/Insufficient memory/)) return 'Not enough memory on any machine';
  if (has(/Insufficient cpu/)) return 'Not enough CPU on any machine';
  if (has(/Insufficient [\w.-]+\/gpu|Insufficient gpu/)) return 'No free GPU on any machine';
  const [, device] = /Insufficient ([\w.-]+\/[\w.-]+)/.exec(plain) ?? [];
  if (device) return `No free ${device.split('/').pop()} on any machine`;
  if (has(/Insufficient ephemeral-storage|disk-pressure/)) return 'Not enough disk space on any machine';
  if (has(/volume node affinity conflict/)) return 'Volume is on another machine';
  if (has(/Too many pods/)) return 'Too many pods on every machine';
  if (has(/free ports/)) return 'Port is in use on every machine';
  if (has(/pod topology spread|anti-affinity/)) return 'No machine left for another copy';
  if (has(/node affinity|node selector|nodeselector/i)) return 'No machine matches';
  if (has(/were unschedulable/)) return 'Scheduling is paused on every machine';
  if (has(/untolerated taint/))
    return has(/unreachable|not-ready/) ? 'Machines are offline' : 'No machine accepts this app';
  return has(/no nodes available/) ? 'No machine available' : 'No machine found for this app';
}

export const evicted = (message: string) => {
  if (/memory/i.test(message)) return 'Evicted, memory of the machine was full';
  if (/ephemeral-storage|disk|inode/i.test(message)) return 'Evicted, disk of the machine was full';
  return 'Evicted by the machine';
};

const FRESH = 10 * 60_000;
export function problemOf(pod: Pod, now: number, lostNodes?: ReadonlySet<string>): string | undefined {
  if (pod.reason === 'Evicted') return evicted(pod.message ?? '');
  if (pod.reason === 'NodeLost' || (pod.node && lostNodes?.has(pod.node))) return 'Machine offline';
  if (pod.reason === 'NodeShutdown' || pod.reason === 'Terminated') return 'Machine was shut down';
  if (pod.unscheduled) return scheduleProblem(pod.unscheduled);
  for (const container of [...pod.inits, ...pod.containers]) {
    if (container.state === 'waiting') {
      const problem = waitProblem(container);
      if (problem) return problem;
    }
    if (container.state === 'ended' && container.exit !== 0) return endProblem(container.reason, container.exit);
  }
  if (pod.phase === 'Pending' && pod.created && now - pod.created > FRESH) return 'Waits for a volume or the network';
  if (
    pod.phase === 'Running' &&
    !pod.ready &&
    !pod.deleting &&
    pod.containers.some(({ state, ready, since }) => state === 'running' && !ready && now - (since ?? now) > 120_000)
  )
    return 'Health check fails';
  return undefined;
}

export const isStuck = (pod: Pod): boolean =>
  pod.phase === 'Failed' ||
  pod.unscheduled !== undefined ||
  [...pod.inits, ...pod.containers].some(
    ({ state, reason, restarts, exit }) =>
      (state === 'waiting' && !/^(ContainerCreating|PodInitializing)$/.test(reason ?? '')) ||
      (state === 'ended' && exit !== 0) ||
      (restarts > 2 && state !== 'running'),
  );
