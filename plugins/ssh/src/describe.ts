import type { Draft, machine } from '@labstead/sdk';

export interface Described {
  system: string;
  user: string;
  root: 'yes' | 'some' | 'password' | 'no';
  power: boolean;
  name: string;
  os: string;
  facts: Partial<Draft<typeof machine>>;
}

const inner = /^(docker|br-|veth|cni|flannel|cali|cilium|lxc|virbr|kube|podman|fwbr|fwpr|fwln|tap)/;
const archs: Record<string, 'amd64' | 'arm64'> = { x86_64: 'amd64', amd64: 'amd64', aarch64: 'arm64', arm64: 'arm64' };
const plain = (text: string | undefined) => text?.replace(/^"(.*)"$/, '$1');

export function readDescription(text: string, now: number): Described {
  const words = new Map<string, string>();
  const macs: string[] = [];
  const ips: string[] = [];
  for (const line of text.split('\n')) {
    const at = line.indexOf(' ');
    if (at < 0) continue;
    const key = line.slice(0, at);
    const value = line.slice(at + 1).trim();
    if (key === 'mac') macs.push(value.toLowerCase());
    else if (key === 'ip') {
      const [card = '', address = ''] = value.split(' ');
      if (address && !inner.test(card) && !/^(127\.|169\.254\.|::1$|fe80:)/.test(address)) ips.push(address);
    } else if (value && !words.has(key)) words.set(key, value);
  }
  const container = words.has('container');
  const virtual = words.has('virtual');
  const arch = words.get('arch') ?? '';
  const uptime = Number(words.get('uptime')?.split(' ')[0]);
  const booted = Number(/sec = (\d+)/.exec(words.get('boottime') ?? '')?.[1]) * 1000;
  const bootedAt = Number.isFinite(uptime) ? now - uptime * 1000 : booted;
  const os = (plain(words.get('NAME')) ?? words.get('system') ?? '').replace(/ GNU\/Linux$| Linux$/, '');
  const host = (words.get('host') ?? '').split('.')[0]!;
  return {
    system: words.get('system') ?? '',
    user: words.get('user') ?? '',
    root: (words.get('root') as Described['root']) ?? 'no',
    power: words.has('root') && !words.has('power'),
    name: host,
    os: [os, plain(words.get('VERSION_ID'))].filter(Boolean).join(' '),
    facts: {
      type: container ? 'container' : virtual ? 'virtual' : 'physical',
      threads: Number(words.get('threads')) || undefined,
      ...(Number.isFinite(bootedAt) ? { bootedAt: Math.round(bootedAt) } : {}),
      arch: archs[arch] ?? (arch.startsWith('arm') ? 'arm' : 'other'),
      os,
      osVersion: plain(words.get('VERSION_ID')),
      kernel: words.get('kernel'),
      machineId: words.get('machineid'),
      macs: [...new Set(macs)],
      hostnames: host ? [host] : [],
      ips,
    },
  };
}
