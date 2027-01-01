import { type Any, MINUTE, pageAt } from '../../_media/api.ts';
import { query } from './query.ts';
import { type Machine, type Measured, measure, sources, TEMPERATURE } from './values.ts';

export interface Node {
  mg: string;
  nm: string;
  v?: string;
  state?: string;
  labels?: Record<string, string>;
  hw?: { architecture?: string; cpus?: string; memory?: string; virtualization?: string; container?: string };
  os?: { nm?: string; v?: string; kernel?: { nm?: string; v?: string } };
}
type Space = Pick<Machine, 'diskUsed' | 'diskSize'>;
interface Slow {
  at: number;
  nodes: Node[];
  spaces: Map<string, Space>;
  booted: Map<string, number>;
  warm: Map<string, number>;
}

const SLOW_AGE = MINUTE;
const GIB = 2 ** 30;
const LIVE = ['system.cpu', 'system.load', 'system.ram', 'mem.swap', 'system.net'].join('|');
const madeUpName = /^[0-9a-f]{12}$/;
const elsewhere = /^(nfs|cifs|smb|fuse|squashfs|tmpfs|devtmpfs|9p|iso9660|ramfs|ceph)/;
const shapes: Record<string, Machine['shape']> = {
  laptop: 'laptop',
  notebook: 'laptop',
  desktop: 'desktop',
  server: 'server',
  mini: 'mini',
  'mini-pc': 'mini',
};
const archs: Record<string, Machine['arch']> = { x86_64: 'amd64', aarch64: 'arm64', armv7l: 'arm', armv6l: 'arm' };

let slow: Slow | undefined;

const known = (text: string | undefined) => (text && !/^(unknown|none|n\/a)$/i.test(text) ? text : undefined);

export const readNodes = async (lab: Any): Promise<Node[]> => {
  const { nodes } = await lab.get<{ nodes?: Node[] }>('/api/v2/nodes');
  if (!Array.isArray(nodes)) throw new Error('There is no Netdata at this address');
  return nodes;
};

async function readSpaces(lab: Any): Promise<Map<string, Space>> {
  const cells = await query(lab, {
    scope_contexts: 'disk.space',
    group_by: 'node,dimension,label',
    group_by_label: 'filesystem,mount_point',
    aggregation: 'sum',
    after: -60,
    points: 1,
  });
  const mounts = new Map<string, { node: string; type: string; used: number; avail: number }>();
  for (const { names, value } of cells) {
    const [dimension = '', type = '', ...rest] = names;
    const node = rest.at(-1) ?? '';
    const key = [node, type, ...rest].join(',');
    const mount = mounts.get(key) ?? { node, type, used: 0, avail: 0 };
    if (dimension === 'used') mount.used = value;
    if (dimension === 'avail') mount.avail = value;
    mounts.set(key, mount);
  }
  const spaces = new Map<string, Space>();
  const seen = new Set<string>();
  for (const { node, type, used, avail } of mounts.values()) {
    const same = `${node} ${type} ${used} ${avail}`;
    if (elsewhere.test(type) || used + avail === 0 || seen.has(same)) continue;
    seen.add(same);
    const before = spaces.get(node);
    spaces.set(node, {
      diskUsed: (before?.diskUsed ?? 0) + used * GIB,
      diskSize: (before?.diskSize ?? 0) + (used + avail) * GIB,
    });
  }
  return spaces;
}

const readOne = async (lab: Any, context: string, aggregation: string, labels?: string) =>
  new Map(
    (
      await query(lab, {
        scope_contexts: context,
        scope_labels: labels,
        group_by: 'node',
        aggregation,
        after: -60,
        points: 1,
      })
    ).map(({ names, value, at }) => [names[0] ?? '', { value, at }] as const),
  );

async function readSlow(lab: Any): Promise<Slow> {
  if (slow && Date.now() - slow.at < SLOW_AGE) return slow;
  const [nodes, spaces, uptimes, heat] = await Promise.all([
    readNodes(lab),
    readSpaces(lab),
    readOne(lab, 'system.uptime', 'max'),
    readOne(lab, TEMPERATURE, 'max', sources.temperature.labels),
  ]);
  slow = {
    at: Date.now(),
    nodes,
    spaces,
    booted: new Map([...uptimes].map(([node, { value, at }]) => [node, at - value * 1000])),
    warm: new Map([...heat].map(([node, { value }]) => [node, value])),
  };
  return slow;
}

async function readLive(lab: Any): Promise<Map<string, Measured>> {
  const cells = await query(lab, {
    scope_contexts: LIVE,
    group_by: 'node,context,dimension',
    aggregation: 'sum',
    after: -15,
    points: 1,
  });
  const nodes = new Map<string, Map<string, Map<string, number>>>();
  for (const { names, value } of cells) {
    const [dimension = '', node = '', context = ''] = names;
    const contexts = nodes.get(node) ?? new Map<string, Map<string, number>>();
    const values = contexts.get(context) ?? new Map<string, number>();
    values.set(dimension, value);
    contexts.set(context, values);
    nodes.set(node, contexts);
  }
  return new Map([...nodes].map(([node, contexts]) => [node, measure(contexts)]));
}

function typeOf({ hw }: Node): Machine['type'] {
  if (/^(lxc|systemd-nspawn|openvz)/.test(hw?.container ?? '')) return 'container';
  return known(hw?.virtualization) ? 'virtual' : 'physical';
}

function stateOf({ state, labels }: Node): Machine['state'] {
  if (state === undefined || state === 'reachable') return 'online';
  return labels?._is_ephemeral === 'true' ? 'stopped' : 'offline';
}

const factsOf = (node: Node): Machine => {
  const { mg, nm, labels = {}, hw, os } = node;
  return {
    id: mg,
    name: nm,
    state: stateOf(node),
    type: typeOf(node),
    shape: shapes[labels._hw_product_type?.toLowerCase() ?? ''],
    hostnames: madeUpName.test(nm) ? [] : [nm],
    threads: Number(hw?.cpus) || undefined,
    memorySize: Number(hw?.memory) || undefined,
    chip: known(labels._system_cpu_model),
    model: known(labels._hw_product_name),
    arch: archs[hw?.architecture ?? ''],
    os: known(os?.nm)?.replace(/ (GNU\/)?Linux$/, ''),
    osVersion: known(os?.v),
    kernel: os?.kernel?.nm === 'Linux' ? known(os.kernel.v) : undefined,
  };
};

export async function collectMachines(lab: Any): Promise<{ machine: Machine[] }> {
  const [{ nodes, spaces, booted, warm }, live] = await Promise.all([readSlow(lab), readLive(lab)]);
  const link = pageAt(lab, '/');
  return {
    machine: nodes.map((node) => {
      const facts = { ...factsOf(node), link };
      if (facts.state !== 'online') return facts;
      return {
        ...facts,
        ...spaces.get(node.mg),
        bootedAt: booted.get(node.mg),
        temperature: warm.get(node.mg),
        ...live.get(node.mg),
      };
    }),
  };
}
