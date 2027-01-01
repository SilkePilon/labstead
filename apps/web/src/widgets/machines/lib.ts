import type { Item } from '@labstead/sdk';
import { useMemo } from 'react';
import { useItems, useMe } from '../../live/hooks';
import { type AnyItem, actionsFor, type ItemOf, type Offer } from '../../live/kinds';
import { byAge, type Machine } from '../../live/lab';

export type App = ItemOf<'app'>;
export const RED = '#e05a65';
export const AMBER = '#e5a95e';
export const machineWords = { offline: 'Offline', stopped: 'Stopped', starting: 'Starting', online: 'Online' } as const;

export interface Nest {
  machine: Machine;
  guests: Machine[];
}
export function nestsOf(machines: readonly Machine[]): Nest[] {
  const byId = new Map(machines.map((machine) => [machine.id, machine]));
  const rootOf = (machine: Machine) => {
    const seen = new Set<string>();
    let at = machine;
    while (at.host !== undefined && byId.has(at.host)) {
      if (seen.has(at.id)) return machine;
      seen.add(at.id);
      at = byId.get(at.host)!;
    }
    return at;
  };
  const nests = new Map<string, Nest>();
  const nestOf = (machine: Machine) => {
    const nest = nests.get(machine.id) ?? { machine, guests: [] };
    nests.set(machine.id, nest);
    return nest;
  };
  for (const machine of [...machines].sort(byAge)) {
    const root = rootOf(machine);
    if (root === machine) nestOf(machine);
    else nestOf(root).guests.push(machine);
  }
  return [...nests.values()].sort((a, b) => byAge(a.machine, b.machine));
}
const urgent = (machine: Machine) => Number(machine.state === 'offline');
export interface Placed {
  machine: Machine;
  inside: boolean;
}
export function pickMachines(machines: readonly Machine[], most: number): Placed[] {
  const nests = nestsOf(machines);
  const all = nests.flatMap(({ machine, guests }) => [
    { machine, inside: false },
    ...guests.map((guest) => ({ machine: guest, inside: true })),
  ]);
  if (all.length <= most) return all;
  const roots = nests.map(({ machine }) => ({ machine, inside: false }));
  const lost = all.filter(({ machine, inside }) => inside && machine.state === 'offline');
  return [...lost, ...roots].sort((a, b) => urgent(b.machine) - urgent(a.machine)).slice(0, most);
}

export function useSteady<T>(value: T, signature: string): T {
  return useMemo(() => value, [signature]);
}
export function useOffers(item: Pick<Item, 'id'> | undefined): Map<string, Offer> {
  const me = useMe();
  return useMemo(() => {
    const own = item as AnyItem | undefined;
    if (!own) return new Map();
    const cannot = Array.isArray(own.cannot) ? (own.cannot as string[]) : [];
    return new Map(
      actionsFor(own)
        .filter(({ id, permission }) => me?.can[permission] !== 'block' && !cannot.includes(id))
        .map((offer) => [offer.id, offer]),
    );
  }, [item, me]);
}
export function useById<K extends 'app' | 'machine' | 'disk' | 'pool'>(kind: K): Map<string, ItemOf<K>> {
  const { items } = useItems(kind);
  return useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
}
