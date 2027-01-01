import type { SetupChange } from '@labstead/protocol';
import { memoryStep, type Setup } from '@labstead/sdk';
import type { Format } from '../../format';
import type { IconName } from '../../ui/icon';

export type Key = keyof SetupChange;
export type Draft = SetupChange;
export const MIB = 1024 ** 2;
export const MINUTE = 60_000;
export const LEAST = 64 * MIB;

export const snap = (value: number, most: number) =>
  Math.min(most, Math.max(LEAST, Math.round(value / memoryStep(value)) * memoryStep(value)));
export function stepped(from: number, steps: number, most: number) {
  const way = Math.sign(steps);
  let value = from;
  for (let i = Math.abs(steps); i > 0; i--) value = snap(value + way * memoryStep(value + way), most);
  return value;
}

const canonical = (setup: Setup, key: Key): unknown => {
  if (key === 'machines') return [...(setup.machines ?? [])].sort();
  if (key === 'storage') return (setup.storage ?? []).map(({ id, size }) => [id, size]);
  if (key === 'variables')
    return (setup.variables ?? []).map(({ name, value, secret }) => [name, value ?? null, secret ?? null]);
  return setup[key] ?? null;
};
export const isSame = (a: Setup, b: Setup, key: Key) =>
  JSON.stringify(canonical(a, key)) === JSON.stringify(canonical(b, key));

export function merged(base: Setup, draft: Draft): Setup {
  const { storage, ...rest } = draft;
  const sizes = new Map(storage?.map(({ id, size }) => [id, size]));
  return {
    ...base,
    ...rest,
    ...(storage && {
      storage: base.storage?.map((one) => (sizes.has(one.id) ? { ...one, size: sizes.get(one.id) } : one)),
    }),
  };
}
export function tidied(base: Setup, draft: Draft): Draft {
  const now = merged(base, draft);
  return Object.fromEntries(Object.entries(draft).filter(([key]) => !isSame(base, now, key as Key))) as Draft;
}

export const reachNames = { public: 'Public', private: 'Private', local: 'Local only' } as const;
export const restartNames = { always: 'Always', failure: 'On failure', never: 'Never' } as const;

export interface Row {
  id: string;
  key: Key;
  icon: IconName;
  name: string;
  from?: string;
  to: string;
  undo: (draft: Draft) => Draft;
}
const without = (key: Key) => (draft: Draft) => {
  const { [key]: _, ...rest } = draft;
  return rest;
};

export function rowsOf(base: Setup, now: Setup, format: Format, nameOf: (machine: string) => string): Row[] {
  const rows: Row[] = [];
  const add = (key: Key, icon: IconName, name: string, text: (setup: Setup) => string) => {
    if (!isSame(base, now, key))
      rows.push({ id: key, key, icon, name, from: text(base), to: text(now), undo: without(key) });
  };
  const amount = (value: number | null | undefined) => (value ? format.memory(value) : 'No limit');
  const places = (machines: string[] | undefined) =>
    !machines?.length
      ? 'Any machine'
      : machines.length === 1
        ? nameOf(machines[0]!)
        : format.plural(machines.length, 'machine');
  add('image', 'package', 'Image', ({ image }) => image?.split('/').at(-1) ?? 'None');
  add('memory', 'memory', 'Memory', ({ memory }) => amount(memory));
  if (isSame(base, now, 'memory'))
    add('reserved', 'memory', 'Reserved memory', ({ reserved }) => (reserved ? format.memory(reserved) : 'None'));
  add('cpu', 'cpu', 'CPU', ({ cpu }) => (cpu ? format.plural(cpu, 'core') : 'No limit'));
  add('wait', 'activity', 'Health check', ({ wait }) => (wait ? format.duration(wait) : 'Off'));
  add('restart', 'restart', 'Restart', ({ restart }) => (restart ? restartNames[restart] : 'Never'));
  add('replicas', 'copy', 'Replicas', ({ replicas }) => String(replicas ?? 1));
  add('reach', 'globe', 'Exposure', ({ reach }) => (reach ? reachNames[reach] : 'Unknown'));
  add('machines', 'server', 'Machines', ({ machines }) => places(machines));
  for (const volume of now.storage ?? []) {
    const old = base.storage?.find(({ id }) => id === volume.id);
    if (!old || old.size === volume.size) continue;
    rows.push({
      id: `storage ${volume.id}`,
      key: 'storage',
      icon: 'drive',
      name: volume.name,
      from: format.bytes(old.size ?? 0),
      to: format.bytes(volume.size ?? 0),
      undo: ({ storage, ...rest }) => ({ ...rest, storage: storage?.filter(({ id }) => id !== volume.id) }),
    });
  }
  const before = new Map(base.variables?.map((variable) => [variable.name, variable]));
  for (const variable of now.variables ?? []) {
    const old = before.get(variable.name);
    before.delete(variable.name);
    if (old && old.value === variable.value && old.secret === variable.secret) continue;
    rows.push({
      id: `variable ${variable.name}`,
      key: 'variables',
      icon: 'code',
      name: variable.name,
      to: old ? 'Edited' : 'Added',
      undo: (draft) => ({
        ...draft,
        variables: draft.variables?.flatMap((one) => (one.name !== variable.name ? [one] : old ? [old] : [])),
      }),
    });
  }
  for (const old of before.values())
    rows.push({
      id: `variable ${old.name}`,
      key: 'variables',
      icon: 'code',
      name: old.name,
      to: 'Removed',
      undo: (draft) => ({ ...draft, variables: [...(draft.variables ?? []), old] }),
    });
  return rows;
}
