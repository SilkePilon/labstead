import type {
  CallInput,
  CallName,
  CallOutput,
  Documents,
  Issue,
  Settings,
  SettingsPatch,
  Task,
} from '@labstead/protocol';
import type { Permission } from '@labstead/sdk';
import { useCallback, useEffect, useMemo, useReducer, useState, useSyncExternalStore } from 'react';
import { applyLook } from '../state/look';
import { answerOf, hear, load, type ReadState, renew } from './answers';
import { run } from './call';
import type { AnyItem, ItemOf, StandardKind } from './kinds';
import { line } from './line';
import { type DocTopic, docOf, entryOf, follow, isReady, type ListTopic, listOf, setDoc } from './topics';

export type { ReadState };

type Id = StandardKind | (string & {});

const never = () => () => {};
function useTopic<T>(name: string | null, read: () => T): T {
  const listen = useCallback((run: () => void) => (name ? follow(name, run) : never()), [name]);
  return useSyncExternalStore(listen, read);
}
export const useLost = () => line.use((now) => now.state === 'lost');

const standingOf = (kind: string) => docOf('kinds')?.find((entry) => entry.id === kind)?.state;
function stateOf(kind: string, lost: boolean, some: boolean): ReadState {
  if (some) return lost ? 'lost' : 'ready';
  const standing = standingOf(kind);
  if (standing === 'none') return 'none';
  if (lost) return 'lost';
  return isReady(`items:${kind}`) && standing !== 'waiting' ? 'ready' : 'loading';
}

export function useItems<K extends Id>(kind: K): { state: ReadState; items: readonly ItemOf<K>[] } {
  const name = `items:${kind}` as const;
  const items = useTopic(name, () => listOf(name)) as readonly ItemOf<K>[];
  const lost = useLost();
  const ready = useTopic(name, () => isReady(name));
  const standing = useTopic('kinds', () => standingOf(kind));
  return useMemo(() => ({ state: stateOf(kind, lost, items.length > 0), items }), [kind, items, lost, ready, standing]);
}
export function useItem<K extends Id>(
  kind: K,
  id: string | undefined,
): { state: ReadState; item: ItemOf<K> | undefined } {
  const name = `items:${kind}` as const;
  const item = useTopic(name, () => (id ? entryOf(name, id) : undefined)) as ItemOf<K> | undefined;
  const { state, items } = useItems(kind);
  return { state: item || state !== 'ready' || !items.length ? state : 'none', item };
}

export function useEvery(kinds: readonly string[]): readonly AnyItem[] {
  const key = kinds.join();
  const [turn, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const stops = kinds.map((kind) => follow(`items:${kind}`, redraw));
    return () => {
      for (const stop of stops) stop();
    };
  }, [key]);
  return useMemo(() => kinds.flatMap((kind) => listOf(`items:${kind}`) as readonly AnyItem[]), [key, turn]);
}

export const useList = <T extends ListTopic>(name: T) => useTopic(name, () => listOf(name));
export const useDoc = <T extends DocTopic>(name: T): Documents[T] | undefined => useTopic(name, () => docOf(name));
export const useSettings = () => useDoc('settings')!;
export const useMe = () => useDoc('me');
export const useMay = (permission: Permission) => useDoc('me')?.can[permission] !== 'block';

const worst = (a: Issue, b: Issue) => Number(b.tone === 'bad') - Number(a.tone === 'bad') || b.since - a.since;
export function useIssues(): { state: ReadState; issues: Issue[] } {
  const all = useList('issues');
  const ready = useTopic('issues', () => isReady('issues'));
  const lost = useLost();
  return useMemo(
    () => ({
      state: lost ? 'lost' : ready ? 'ready' : 'loading',
      issues: all.filter((issue) => !issue.ended && !issue.muted).sort(worst),
    }),
    [all, ready, lost],
  );
}
export const useTasks = (): readonly Task[] => useList('tasks');
export const useTask = (id: string | undefined): Task | undefined =>
  useTopic('tasks', () => (id ? entryOf('tasks', id) : undefined));

export async function saveSettings(patch: SettingsPatch) {
  const before = docOf('settings')!;
  const next = { ...before } as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    const old = next[key];
    next[key] = value && typeof value === 'object' && !Array.isArray(value) ? { ...(old as object), ...value } : value;
  }
  const show = (settings: Settings) => {
    setDoc('settings', settings);
    applyLook(settings.look);
  };
  show(next as unknown as Settings);
  try {
    show(await run('settings.save', patch));
  } catch (error) {
    show(before);
    throw error;
  }
}

export interface CallOptions {
  every?: number;
  fresh?: number;
}
export function useCall<N extends CallName>(
  name: N,
  input: CallInput<N> | null,
  { every, fresh = 5000 }: CallOptions = {},
): { state: ReadState; data: CallOutput<N> | undefined; fault?: string; again: () => Promise<void> } {
  const key = input === null ? '' : `${name} ${JSON.stringify(input)}`;
  const [, redraw] = useState(0);
  const again = useCallback(() => (key ? renew(key, name, input) : Promise.resolve()), [key]);
  const lost = useLost();
  useEffect(() => {
    if (!key) return;
    const tell = () => redraw((n) => n + 1);
    const leave = hear(key, tell);
    const old = answerOf(key);
    if (!lost && (!old || old.state !== 'ready' || Date.now() - old.at > fresh)) void load(key, name, input);
    const timer =
      every && !lost
        ? setInterval(() => document.visibilityState === 'visible' && void load(key, name, input), every)
        : undefined;
    return () => {
      leave();
      clearInterval(timer);
    };
  }, [key, every, lost]);
  const now = answerOf(key);
  return {
    state: !key ? 'none' : (now?.state ?? 'loading'),
    data: now?.data as CallOutput<N> | undefined,
    fault: now?.fault,
    again,
  };
}

const HOURS = 24;
export function useSums(kind: string, id: string | undefined, field: string): number | null {
  const hour = Math.floor(Date.now() / 3_600_000) * 3_600_000;
  const input = id ? { of: [{ kind, id, field }], from: hour - (HOURS - 1) * 3_600_000, by: 'hour' as const } : null;
  const { data } = useCall('series.sums', input, { every: 300_000, fresh: 60_000 });
  const known = data?.[0]?.list.flatMap(({ sum }) => sum ?? []);
  return known ? known.reduce((a, b) => a + b, 0) : null;
}
