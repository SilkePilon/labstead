import { HostError, type Item, type machine } from '@labstead/sdk';
import { read, write } from './api.ts';
import { ready } from './basics.ts';
import { memory } from './memory.ts';
import type { ProxmoxLab } from './options.ts';
import { isGuest, ownId, readPlace } from './places.ts';
import type { GuestEntry, NodeEntry } from './shapes.ts';
import { follow } from './tasks.ts';

interface Refusal {
  unavailable_storages?: string[];
  'unavailable-storages'?: string[];
  'unavailable-resources'?: string[];
  'blocking-ha-resources'?: { sid: string }[];
}
interface Conditions {
  running: number | boolean;
  allowed_nodes?: string[];
  'allowed-nodes'?: string[];
  not_allowed_nodes?: Record<string, Refusal>;
  'not-allowed-nodes'?: Record<string, Refusal>;
  local_disks?: { volid: string; cdrom?: number | boolean; is_cloudinit?: number | boolean }[];
  local_resources?: string[];
}

const pathOf = (guest: GuestEntry) => `/nodes/${guest.node}/${guest.type}/${guest.vmid}`;

function refusalOf(conditions: Conditions, target: string): string | undefined {
  const refused = (conditions.not_allowed_nodes ?? conditions['not-allowed-nodes'])?.[target];
  const storages = refused?.unavailable_storages ?? refused?.['unavailable-storages'];
  if (storages?.length) return `${target} does not have the storage ${storages.join(', ')}`;
  if (refused?.['unavailable-resources']?.length)
    return `${target} does not have the device ${refused['unavailable-resources'].join(', ')}`;
  const blocking = refused?.['blocking-ha-resources'];
  if (blocking?.length) return `High availability keeps ${blocking.map(({ sid }) => sid).join(', ')} apart from it`;
  if (refused && Object.keys(refused).length > 0) return `${target} cannot run this guest`;
  const devices = conditions.local_resources ?? [];
  if (devices.length > 0) return `It uses a device of this node: ${devices.join(', ')}`;
  const cd = conditions.local_disks?.find(({ cdrom, is_cloudinit }) => cdrom && !is_cloudinit);
  return cd ? `Remove the disc ${cd.volid} first` : undefined;
}

const checkMove = (lab: ProxmoxLab, guest: GuestEntry, target: string) =>
  read<Conditions>(lab, `${pathOf(guest)}/migrate`, { target });

export async function chooseTarget(lab: ProxmoxLab, guest: GuestEntry): Promise<string | undefined> {
  const free = ({ maxmem = 0, mem = 0 }: NodeEntry) => maxmem - mem;
  const nodes = memory.resources
    .filter((entry): entry is NodeEntry => entry.type === 'node' && entry.status === 'online')
    .filter((entry) => entry.node !== guest.node && free(entry) > (guest.maxmem ?? 0))
    .sort((a, b) => free(b) - free(a));
  for (const { node } of nodes) {
    const conditions = await checkMove(lab, guest, node);
    if (!refusalOf(conditions, node)) return node;
  }
  return undefined;
}

export async function moveGuest(lab: ProxmoxLab, guest: GuestEntry, target: string): Promise<void> {
  const conditions = await checkMove(lab, guest, target);
  const refusal = refusalOf(conditions, target);
  if (refusal) throw new HostError('denied', refusal);
  const running = Boolean(conditions.running);
  if (guest.type === 'lxc' && running) lab.step('A running container restarts on the other node');
  const params =
    guest.type === 'lxc'
      ? { target, restart: running || undefined }
      : {
          target,
          online: running || undefined,
          'with-local-disks': (conditions.local_disks ?? []).length > 0 || undefined,
        };
  await follow(lab, await write(lab, 'POST', `${pathOf(guest)}/migrate`, params));
}

const nodeNamed = (text: string) => {
  const name = text.replace(/^node\//, '').toLowerCase();
  const found = memory.resources.find((entry) => entry.type === 'node' && entry.node.toLowerCase() === name);
  if (!found) throw new HostError('input', `${text} is not a node of this cluster`);
  return found.node;
};

export async function move(lab: ProxmoxLab, item: Item<typeof machine>, host: string): Promise<void> {
  await ready(lab);
  const place = readPlace(ownId(item, lab.connection.id));
  if (!isGuest(place)) throw new HostError('input', 'A node cannot move');
  const guest = memory.resources.find((entry): entry is GuestEntry => 'vmid' in entry && entry.vmid === place.vmid);
  if (!guest) throw new HostError('missing', 'This guest does not exist anymore');
  const target = nodeNamed(host);
  if (target === guest.node) throw new HostError('input', `It already runs on ${target}`);
  await moveGuest(lab, guest, target);
  lab.refresh('state');
}
