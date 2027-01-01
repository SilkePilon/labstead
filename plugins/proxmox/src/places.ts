import type { Item } from '@labstead/sdk';

export type GuestType = 'qemu' | 'lxc';
export interface Guest {
  type: GuestType;
  vmid: number;
}

export const nodeId = (node: string) => `node/${node}`;
export const guestId = ({ type, vmid }: Guest) => `${type}/${vmid}`;

export type Placed = Pick<Item, 'id' | 'from'>;

export function ownId(item: Placed, connection: string): string {
  return item.from.find((source) => source.plugin === 'proxmox' && source.connection === connection)?.id ?? item.id;
}

export function readPlace(id: string): { node: string } | Guest {
  const [type = '', name = ''] = id.split('/');
  return type === 'qemu' || type === 'lxc' ? { type, vmid: Number(name) } : { node: name };
}

export const isGuest = (place: { node: string } | Guest): place is Guest => 'vmid' in place;
