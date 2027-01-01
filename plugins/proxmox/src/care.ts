import { type disk, HostError, type Item, type pool } from '@labstead/sdk';
import type { ProxmoxLab } from './options.ts';
import { ownId } from './places.ts';
import { needSsh, quote, sshRun } from './ssh.ts';

async function runOn(lab: ProxmoxLab, node: string, command: string): Promise<void> {
  const { code, out, err } = await sshRun(lab, node, command, { timeout: '30s' });
  if (code === 0) return;
  const lines = `${err}\n${out}`.split('\n').filter((line) => line.trim() !== '');
  const told = lines.find((line) => /unable|fail|error|cannot|not (support|open)/i.test(line));
  throw new HostError('service', (told ?? lines.at(-1) ?? 'The command failed').trim());
}

export async function scrub(lab: ProxmoxLab, item: Item<typeof pool>, on: boolean): Promise<void> {
  const [type, node, name] = ownId(item, lab.connection.id).split('/');
  if (type !== 'zfs' || !node || !name) throw new HostError('input', 'Only ZFS pools have a disk check');
  await needSsh(lab, 'A disk check');
  await runOn(lab, node, `zpool scrub ${on ? '' : '-s '}${quote(name)}`);
  lab.refresh('disks');
}

export async function testDisk(lab: ProxmoxLab, item: Item<typeof disk>, length: 'short' | 'long'): Promise<void> {
  const node = ownId(item, lab.connection.id).split('/')[1];
  if (!node || !item.path) throw new HostError('input', 'This disk has no path');
  await needSsh(lab, 'A disk test');
  await runOn(lab, node, `smartctl -t ${length} ${quote(item.path)}`);
}
