import type { Connection, Found, PluginEntry } from '@labstead/protocol';
import { useMemo } from 'react';
import { useItems, useList } from '../live/hooks';
import { useCatalog, useFound, useStates } from './use-plugins';
import { needsKey } from './words';

export interface Target {
  key: string;
  name: string;
  plugin: PluginEntry;
  found?: Found;
  connection?: Connection;
}
export const isLinked = ({ connection }: Target) =>
  connection?.state === 'connected' || connection?.state === 'connecting';
export const addressField = ({ connect }: PluginEntry) =>
  Object.entries(connect?.fields ?? {}).find(([, { type }]) => type === 'address')?.[0];

const bare = (address: string | undefined) => address?.replace(/^[a-z]+:\/\//i, '').replace(/\/+$/, '');
export function connectionOf(found: Found, plugin: PluginEntry, connections: readonly Connection[]) {
  const own = connections.filter((connection) => connection.plugin === found.plugin);
  const field = addressField(plugin);
  return (
    own.find(({ app }) => app !== undefined && app === found.app) ??
    own.find(({ fields }) => field && found.address && bare(fields[field]) === bare(found.address)) ??
    (found.state === 'connected' && own.length === 1 ? own[0] : undefined)
  );
}

const cardOf = new Map<string, string>();
export function withCards(plugin: string, targets: Target[]): Target[] {
  const used = new Set(targets.flatMap(({ key }) => cardOf.get(key) ?? []));
  const taken = new Set<string>();
  return targets.map((target) => {
    const card = cardOf.get(target.key) ?? (used.has(plugin) ? target.key : plugin);
    const key = taken.has(card) ? target.key : card;
    used.add(key);
    taken.add(key);
    cardOf.set(target.key, key);
    return { ...target, key };
  });
}

export const placeOf = ({ plugin, found, connection }: Target) => {
  const field = addressField(plugin);
  return bare((field && connection?.fields[field]) || found?.address);
};
export const isUnplaced = (target: Target) =>
  !target.connection && !placeOf(target) && addressField(target.plugin) !== undefined;

export function useAllTargets(): Target[] {
  const catalog = useCatalog();
  const states = useStates();
  const connections = useList('connections');
  const found = useFound();
  return useMemo(() => {
    const wanted = catalog.filter(
      (plugin) => states.get(plugin.id)?.on && plugin.connect && !plugin.assistant && !plugin.needs,
    );
    return wanted.flatMap((plugin): Target[] => {
      const seen = new Set<string>();
      const fromFound = found.flatMap((one): Target[] => {
        if (one.plugin !== plugin.id || one.state === 'ignored') return [];
        const connection = connectionOf(one, plugin, connections);
        if (connection) seen.add(connection.id);
        if (one.state === 'connected' && !connection) return [];
        if (!one.needs.length && one.state === 'new' && !one.join && !one.apps && !needsKey(plugin)) return [];
        return [{ key: one.id, name: one.name, plugin, found: one, connection }];
      });
      const rest = connections.flatMap((connection): Target[] => {
        if (connection.plugin !== plugin.id || seen.has(connection.id) || connection.of) return [];
        if (connection.state === 'off' || connection.from === 'demo') return [];
        return [{ key: connection.id, name: connection.name || plugin.name, plugin, connection }];
      });
      const all = [...fromFound, ...rest];
      if (!all.length && needsKey(plugin) && !connections.some((connection) => connection.plugin === plugin.id))
        return [{ key: plugin.id, name: plugin.name, plugin }];
      return withCards(plugin.id, all);
    });
  }, [catalog, states, connections, found]);
}
export const isSettled = ({ connection }: Target) => connection?.state === 'connected' && !connection.filled.length;
export function useTargets(): Target[] {
  const all = useAllTargets();
  return useMemo(() => all.filter((target) => !isSettled(target)), [all]);
}

export function useOwnAddress({ plugin, found, connection }: Target): string | undefined {
  const { items } = useItems('app');
  const id = connection?.app ?? found?.app;
  const app = id ? items.find((one) => one.id === id) : undefined;
  const field = addressField(plugin);
  const inside = (address: string | undefined) => /\.svc(\.|:|\/|$)/.test(address ?? '');
  const own = app?.addresses?.some(inside) ? undefined : app?.addresses?.[0];
  const typed = field ? connection?.fields[field] : undefined;
  const given = [app?.link, own, typed, found?.address].find((address) => address && !inside(address));
  if (!given) return undefined;
  const full = /^https?:\/\//i.test(given) ? given : `http://${given}`;
  return URL.canParse(full) ? full : undefined;
}
