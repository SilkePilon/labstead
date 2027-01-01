import type { Draft, Item, machine } from '@labstead/sdk';
import { type Any, MINUTE } from '../../_media/api.ts';
import { ask, askRange, type Labels, type Sample } from './api.ts';
import { about, known, live, longWindow, measures, ownLabels, shortWindow, space, threads } from './queries.ts';

type Machine = Draft<typeof machine>;
type Values = Map<string, number>;
interface Slow {
  at: number;
  machines: Map<string, Machine>;
}

const SLOW_AGE = 5 * MINUTE;
const madeUpName = /^[0-9a-f]{12}$/;
const ipv4 = /^\d+\.\d+\.\d+\.\d+$/;
const archs: Record<string, Machine['arch']> = { x86_64: 'amd64', aarch64: 'arm64', armv7l: 'arm', armv6l: 'arm' };
const virtual = /qemu|kvm|vmware|virtualbox|xen|microsoft corporation|bochs/i;

let slow: Slow | undefined;
let reading: Promise<Map<string, Machine>> | undefined;
let window = shortWindow;

export const keyOf = ({ job = '', instance = '' }: Labels) => `${job}/${instance}`;
const byKey = (samples: Sample[]): Values => new Map(samples.map(({ labels, value }) => [keyOf(labels), value]));
const named = (samples: Sample[], name: string) => samples.filter(({ labels }) => labels.__name__ === name);
const plain = (text: string | undefined) =>
  text && !/^(n\/a|none|unknown|default string|system product name|to be filled by o\.e\.m\.)$/i.test(text)
    ? text
    : undefined;

export function spacesOf(samples: Sample[]): Map<string, Pick<Machine, 'diskUsed' | 'diskSize'>> {
  const devices = new Map<string, { key: string; pool: string; size: number; avail: number }>();
  for (const { labels, value } of samples) {
    const { device = '', fstype, __name__: name } = labels;
    const key = keyOf(labels);
    const id = `${key} ${device}`;
    const one = devices.get(id) ?? { key, pool: fstype === 'zfs' ? device.split('/')[0]! : device, size: 0, avail: 0 };
    if (name === 'node_filesystem_size_bytes') one.size = Math.max(one.size, value);
    else one.avail = Math.max(one.avail, value);
    devices.set(id, one);
  }
  const pools = new Map<string, { key: string; used: number; free: number }>();
  for (const { key, pool, size, avail } of devices.values()) {
    const id = `${key} ${pool}`;
    const one = pools.get(id) ?? { key, used: 0, free: 0 };
    pools.set(id, { key, used: one.used + Math.max(0, size - avail), free: Math.max(one.free, avail) });
  }
  const spaces = new Map<string, { diskUsed: number; diskSize: number }>();
  for (const { key, used, free } of pools.values()) {
    const one = spaces.get(key) ?? { diskUsed: 0, diskSize: 0 };
    if (used + free > 0) spaces.set(key, { diskUsed: one.diskUsed + used, diskSize: one.diskSize + used + free });
  }
  return spaces;
}

async function readFacts(lab: Any): Promise<Map<string, Machine>> {
  const names = await ask(lab, known);
  const empty: Sample[] = [];
  const [facts, cores, filesystems] =
    names.length === 0
      ? [empty, empty, empty]
      : await Promise.all([ask(lab, about), ask(lab, threads), ask(lab, space)]);
  const labelsOf = (name: string) => new Map(named(facts, name).map(({ labels }) => [keyOf(labels), labels]));
  const [systems, boards] = [labelsOf('node_os_info'), labelsOf('node_dmi_info')];
  const booted = byKey(named(facts, 'node_boot_time_seconds'));
  const [counts, spaces] = [byKey(cores), spacesOf(filesystems)];
  const machines = new Map(
    names.map(({ labels }): [string, Machine] => {
      const key = keyOf(labels);
      const host = labels.instance?.replace(/:\d+$/, '').replace(/^\[|\]$/g, '') ?? '';
      const nodename = labels.nodename ?? '';
      const hasName = nodename !== '' && !madeUpName.test(nodename);
      const [system, board] = [systems.get(key), boards.get(key)];
      const maker = `${board?.system_vendor ?? ''} ${board?.product_name ?? ''}`;
      const boot = booted.get(key);
      return [
        key,
        {
          id: key,
          name: hasName ? nodename : host,
          state: 'online',
          type: virtual.test(maker) ? 'virtual' : 'physical',
          hostnames: hasName ? [nodename] : [],
          ips: ipv4.test(host) && !host.startsWith('127.') ? [host] : undefined,
          arch: archs[labels.machine ?? ''],
          os: plain(system?.name)?.replace(/ (GNU\/)?Linux$/, ''),
          osVersion: plain(system?.version_id),
          kernel: labels.sysname === 'Linux' ? labels.release : undefined,
          model: virtual.test(maker) ? undefined : plain(board?.product_name),
          bootedAt: boot === undefined ? undefined : boot * 1000,
          threads: counts.get(key),
          ...spaces.get(key),
        },
      ];
    }),
  );
  slow = { at: Date.now(), machines };
  return machines;
}

function readSlow(lab: Any): Promise<Map<string, Machine>> {
  if (slow && Date.now() - slow.at < SLOW_AGE) return Promise.resolve(slow.machines);
  reading ??= readFacts(lab).finally(() => {
    reading = undefined;
  });
  return reading;
}

export const machineKeys = async (lab: Any) => new Set((await readSlow(lab)).keys());

export async function collectMachines(lab: Any): Promise<{ machine: Machine[] }> {
  const machines = await readSlow(lab);
  if (machines.size === 0) return { machine: [] };
  const rate = (name: string) => ask(lab, measures[name]!('', window)).then(byKey);
  const [values, cpu, download, upload, warm] = await Promise.all([
    ask(lab, live),
    rate('cpu'),
    rate('download'),
    rate('upload'),
    rate('temperature'),
  ]);
  const pick = (name: string) => byKey(named(values, name));
  const [load, total, available, swapTotal, swapFree] = [
    pick('node_load1'),
    pick('node_memory_MemTotal_bytes'),
    pick('node_memory_MemAvailable_bytes'),
    pick('node_memory_SwapTotal_bytes'),
    pick('node_memory_SwapFree_bytes'),
  ];
  if (cpu.size === 0 && load.size > 0) window = longWindow;
  return {
    machine: [...machines].map(([key, facts]) => {
      if (!load.has(key) && !total.has(key)) {
        const { diskUsed: _u, diskSize: _s, bootedAt: _b, ...rest } = facts;
        return { ...rest, state: 'offline' as const };
      }
      const [size, free, swap, swapLeft] = [total.get(key), available.get(key), swapTotal.get(key), swapFree.get(key)];
      return {
        ...facts,
        cpu: cpu.has(key) ? Math.min(100, Math.max(0, cpu.get(key)!)) : undefined,
        load: load.get(key),
        memorySize: size,
        memoryUsed: size !== undefined && free !== undefined ? size - free : undefined,
        ...(swap && swapLeft !== undefined && { swapSize: swap, swapUsed: swap - swapLeft }),
        download: download.get(key),
        upload: upload.get(key),
        temperature: warm.get(key),
      };
    }),
  };
}

interface Asked {
  field: string;
  from: number;
  to: number;
  step: number;
}
export async function machineHistory(lab: Any, { id }: Item, { field, ...range }: Asked): Promise<[number, number][]> {
  const measure = measures[field];
  const split = id.indexOf('/');
  if (!measure || split < 0) return [];
  const wide = `${Math.max(300, Math.ceil(range.step / 1000))}s`;
  const [line] = await askRange(lab, measure(ownLabels(id.slice(0, split), id.slice(split + 1)), wide), range);
  return line?.points ?? [];
}
