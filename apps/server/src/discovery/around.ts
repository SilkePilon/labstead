import { existsSync, readFileSync } from 'node:fs';
import { hostname, networkInterfaces } from 'node:os';
import type { Part } from './apps/rules.ts';

export interface Around {
  container: boolean;
  cluster: boolean;
  hasCluster: boolean;
  name: string;
  ids: string[];
  user: number;
  groups: number[];
  mapped: boolean;
  guarded: boolean;
  gateway: string | null;
  domains: string[];
  nets: { address: string; cidr: string; mac: string }[];
}
interface Senses {
  read(path: string): string | undefined;
  exists(path: string): boolean;
  variables: Record<string, string | undefined>;
}
const real: Senses = {
  read(path) {
    try {
      return readFileSync(path, 'utf8');
    } catch {
      return undefined;
    }
  },
  exists: existsSync,
  variables: process.env,
};

const gatewayOf = (table = '') => {
  const line = table
    .split('\n')
    .map((row) => row.trim().split(/\s+/))
    .find(([, to]) => to === '00000000');
  const bytes = line?.[2]?.match(/../g);
  return bytes
    ? bytes
        .reverse()
        .map((byte) => Number.parseInt(byte, 16))
        .join('.')
    : null;
};

export const domainsOf = (text = ''): string[] => [
  ...new Set(
    text.split('\n').flatMap((line) => {
      const [word, ...names] = line.trim().toLowerCase().split(/\s+/);
      return word === 'search' || word === 'domain' ? names : [];
    }),
  ),
];

export function lookAround({ read, exists, variables }: Senses = real): Around {
  const cluster =
    variables.KUBERNETES_SERVICE_HOST !== undefined && exists('/var/run/secrets/kubernetes.io/serviceaccount/token');
  const mounts = read('/proc/self/mountinfo') ?? '';
  const [first] = (read('/proc/self/uid_map') ?? '').trim().split('\n');
  const [, outside = '0'] = first?.trim().split(/\s+/) ?? [];
  const { LABSTEAD_KUBECONFIG: file } = variables;
  return {
    hasCluster: cluster || (file !== undefined && exists(file)),
    container: cluster || exists('/.dockerenv') || exists('/run/.containerenv'),
    cluster,
    name: hostname(),
    ids: [...new Set([...mounts.matchAll(/\/containers\/([0-9a-f]{64})\//g)].map(([, id]) => id!))],
    user: process.getuid?.() ?? 0,
    groups: process.getgroups?.() ?? [],
    mapped: outside !== '0',
    guarded:
      read('/sys/fs/selinux/enforce')?.trim() === '1' || /container_t/.test(read('/proc/self/attr/current') ?? ''),
    gateway: gatewayOf(read('/proc/net/route')),
    domains: domainsOf(read('/etc/resolv.conf')),
    nets: Object.values(networkInterfaces())
      .flatMap((list) => list ?? [])
      .filter(({ family, internal }) => family === 'IPv4' && !internal)
      .map(({ address, cidr, mac }) => ({ address, cidr: cidr ?? `${address}/32`, mac })),
  };
}

export function findOwnPart(around: Around, parts: Part[], image: RegExp): Part | undefined {
  if (!around.container) return undefined;
  const marks = [around.name, ...around.ids.map((id) => id.slice(0, 12))].filter((mark) => mark.length > 5);
  const known = parts.find(
    ({ from, name }) => name === around.name || from.some(({ id }) => marks.some((mark) => id.includes(mark))),
  );
  if (known) return known;
  const same = parts.filter((part) => part.image !== undefined && image.test(part.image));
  return same.length === 1 ? same[0] : undefined;
}
