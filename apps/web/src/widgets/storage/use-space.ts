import type { SpaceNode, SpaceRoot, SpaceType, SpaceUnused } from '@labstead/protocol';
import { useEffect, useMemo, useRef } from 'react';
import { DAY } from '../../format';
import { useCall, useDoc, useMay, useTasks } from '../../live/hooks';
import { serverNow } from '../../live/time';

export interface Thing {
  key: string;
  name: string;
  bytes: number;
  used: number | null;
  changed?: number;
  note?: string;
  unused?: boolean;
  live?: boolean;
  many?: number;
  kids: Thing[];
}
export interface Folder extends Thing {
  type: SpaceType;
  icon?: string;
  logo?: string;
  count?: number;
  added?: number;
  at: { root: string; id: string }[];
}
const thingOf = (root: string, node: SpaceNode): Thing => ({
  key: `${root}/${node.id}`,
  name: node.name,
  bytes: node.bytes,
  used: node.used,
  changed: node.changed,
  note: node.note,
  unused: node.unused,
  live: node.live,
  many: node.more ? Math.max(1, node.count ?? 1) : undefined,
  kids: (node.kids ?? []).map((kid) => thingOf(root, kid)),
});
const grouped: ReadonlySet<SpaceType> = new Set(['folder']);
const sum = (list: readonly { bytes: number }[]) => list.reduce((total, { bytes }) => total + bytes, 0);
const largest = <T extends { bytes: number }>(list: T[]) => list.sort((a, b) => b.bytes - a.bytes);

function foldersOf(roots: readonly SpaceRoot[]): Folder[] {
  const found = new Map<string, Folder>();
  for (const root of roots)
    for (const node of root.tree.kids ?? []) {
      const type = node.type ?? 'folder';
      const key = grouped.has(type) ? `${root.id}/${node.id}` : type;
      const thing = thingOf(root.id, node);
      const known = found.get(key);
      const at = { root: root.id, id: node.id };
      if (!known) {
        found.set(key, {
          ...thing,
          key,
          type,
          icon: node.icon,
          logo: node.logo,
          count: node.count,
          added: node.added,
          at: [at],
        });
        continue;
      }
      const rest = [...known.kids, ...thing.kids].filter(({ many }) => many);
      found.set(key, {
        ...known,
        bytes: known.bytes + thing.bytes,
        changed: Math.max(known.changed ?? 0, thing.changed ?? 0) || undefined,
        logo: known.logo ?? node.logo,
        count:
          known.count === undefined && node.count === undefined ? undefined : (known.count ?? 0) + (node.count ?? 0),
        added: known.added === undefined || node.added === undefined ? undefined : known.added + node.added,
        at: [...known.at, at],
        kids: [
          ...largest([...known.kids, ...thing.kids].filter(({ many }) => !many)),
          ...(rest.length
            ? [
                {
                  ...rest[0]!,
                  bytes: sum(rest),
                  many: rest.reduce((total, { many }) => total + many!, 0),
                },
              ]
            : []),
        ],
      });
    }
  return largest([...found.values()].filter(({ bytes }) => bytes > 0));
}

export function useSpace(disk?: string) {
  const live = useDoc('space');
  const { data, state, again } = useCall('space.roots', { depth: 2 }, { fresh: 60_000 });
  const version = live?.version;
  const seen = useRef(version);
  useEffect(() => {
    if (version === undefined || seen.current === version) return;
    const first = seen.current === undefined;
    seen.current = version;
    if (!first) void again();
  }, [version, again]);
  return useMemo(() => {
    const all = data ?? [];
    const own = all.filter(({ inside }) => !inside || !all.some(({ id }) => id === inside));
    const roots = disk ? all.filter(({ id }) => id === disk) : own;
    const scanned = roots.flatMap((root) => root.scanned ?? []);
    const folders = foldersOf(roots);
    const taken = roots.reduce((total, root) => total + Math.max(0, root.total - root.free), 0);
    const seen = sum(folders);
    return {
      state,
      disks: all,
      roots,
      folders,
      used: Math.max(taken, seen),
      free: seen > taken * 1.05 ? undefined : roots.reduce((total, { free }) => total + free, 0),
      since: Math.min(...roots.flatMap((root) => root.since ?? [])),
      scanned: scanned.length ? Math.min(...scanned) : undefined,
      busy: live?.busy ?? false,
      faults: roots.filter(({ state: now }) => now === 'failed'),
      asleep: roots.filter(({ state: now }) => now === 'asleep'),
    };
  }, [data, state, disk, live?.busy]);
}

export function useOpened(folder: Folder | null): Folder | null {
  const only = folder?.at.length === 1 ? folder.at[0]! : undefined;
  const { data } = useCall('space.open', only ? { ...only, depth: 2 } : null, { fresh: 60_000 });
  return useMemo(() => {
    if (!folder || !only || !data || data.id !== only.id) return folder;
    return { ...folder, kids: largest(thingOf(only.root, data).kids) };
  }, [folder, data]);
}

const running: ReadonlySet<string> = new Set(['waiting', 'approval', 'busy']);
export function useWaste() {
  const unused = useDoc('space')?.unused;
  const version = useDoc('space')?.version;
  const { data, state, again } = useCall('space.unused', {}, { fresh: 30_000 });
  const seen = useRef(version);
  useEffect(() => {
    if (seen.current !== undefined && seen.current !== version) void again();
    seen.current = version;
  }, [version, unused, again]);
  const tasks = useTasks();
  const may = useMay('delete');
  return useMemo(() => {
    const list = largest([...(data ?? [])].filter(({ bytes }) => bytes > 0));
    const going = new Set(
      tasks
        .filter(({ state: now, on }) => on?.kind === 'unused' && running.has(now))
        .flatMap(({ on }) => [on!.id, on!.name]),
    );
    const ready = list.filter(({ id }) => !going.has(id));
    return { list, ready, total: sum(ready), going, state, may, again };
  }, [data, tasks, state, may, again]);
}

const kindOf: Record<string, SpaceType> = {
  downloads: 'downloads',
  images: 'containers',
  volumes: 'containers',
  cache: 'containers',
  logs: 'logs',
};
export const belongs = (one: SpaceUnused, folder: Folder) =>
  folder.kids.some(({ unused, name }) => unused && name === one.name) ||
  (one.type !== 'media' && (kindOf[one.type] ?? 'other') === folder.type);

export const idleOf = ({ used, changed }: Thing) => {
  const last = used ?? changed;
  return last === undefined || last === null ? undefined : Math.max(0, (serverNow() - last) / DAY);
};
export const freshness = (thing: Thing) => {
  if (thing.unused) return 0.8;
  const idle = idleOf(thing);
  return idle === undefined
    ? 0.48
    : idle < 2
      ? 1
      : idle < 8
        ? 0.86
        : idle < 40
          ? 0.66
          : idle < 130
            ? 0.48
            : idle < 220
              ? 0.35
              : 0.25;
};
