import type { Connection, Found, PluginEntry, PluginState } from '@labstead/protocol';
import { useMemo } from 'react';
import { run } from '../live/call';
import { useDoc, useList } from '../live/hooks';
import { useInside } from '../live/session';
import { entryOf, hold, listOf, put, release } from '../live/topics';

const none: PluginEntry[] = [];
export const useEveryPlugin = () => useInside((boot) => boot.catalog, none);
export const useCatalog = () => {
  const all = useEveryPlugin();
  return useMemo(() => all.filter(({ hidden }) => !hidden), [all]);
};
export const useStates = () => {
  const states = useList('plugins');
  return useMemo(() => new Map(states.map((state) => [state.id, state])), [states]);
};
export const usePlugin = (id: string | undefined): { plugin?: PluginEntry; state?: PluginState } => {
  const plugin = useEveryPlugin().find((one) => one.id === id);
  const state = useStates().get(id ?? '');
  return { plugin, state };
};
export const needsLink = ({ connect, needs }: PluginEntry) =>
  Boolean(connect && !connect.optional && !needs && Object.keys(connect.fields).length);
const isLive = (id: string) =>
  listOf('connections').some(({ plugin, state }) => plugin === id && (state === 'connected' || state === 'connecting'));
export async function enablePlugin(plugin: PluginEntry) {
  await turnPlugin(plugin.id, true);
  return needsLink(plugin) && !isLive(plugin.id);
}
export const useLinks = (plugin: string): readonly Connection[] => {
  const all = useList('connections');
  return useMemo(() => all.filter((connection) => connection.plugin === plugin), [all, plugin]);
};

export async function changePlugin(id: string, next: Partial<PluginState>, send: () => Promise<unknown>) {
  const before = entryOf('plugins', id);
  if (before) {
    hold('plugins', id);
    put('plugins', { ...before, ...next });
  }
  try {
    await send();
  } catch (error) {
    if (before) put('plugins', before);
    throw error;
  } finally {
    release('plugins', id);
  }
}
export const turnPlugin = (id: string, on: boolean) => changePlugin(id, { on }, () => run('plugins.turn', { id, on }));

const nothing: readonly Found[] = [];
export const useFound = (): readonly Found[] => useDoc('discovery')?.found ?? nothing;
export function useFresh() {
  const found = useFound();
  return useMemo(() => found.filter(({ fresh, state }) => fresh && state === 'new'), [found]);
}
export function useDetected() {
  const found = useFound();
  const connections = useList('connections');
  return useMemo(
    () =>
      new Set([
        ...found.filter(({ state }) => state !== 'ignored').map(({ plugin }) => plugin),
        ...connections.filter(({ state }) => state === 'connected').map(({ plugin }) => plugin),
      ]),
    [found, connections],
  );
}
