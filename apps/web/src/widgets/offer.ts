import type { PluginEntry } from '@labstead/protocol';
import { useMemo } from 'react';
import { useDoc, useItems, useList, useMay } from '../live/hooks';
import { isOn, providersOf } from '../live/kinds';
import { inside } from '../live/session';
import { docOf, isReady, listOf } from '../live/topics';
import type { Widget } from './kit';
import { widgetOf } from './registry';

export function hasKind(kind: string) {
  const all = docOf('kinds');
  const standing = all?.find((entry) => entry.id === kind)?.state;
  if (standing && standing !== 'none') return true;
  if (providersOf(kind).length) return true;
  return !all && !(inside()?.catalog ?? []).some((plugin) => plugin.provides.includes(kind));
}
export function isOffered(kind: string, source?: string) {
  const widget = widgetOf(kind, source);
  if (!widget || (widget.when && !widget.when())) return false;
  if (kind.includes(':') && !isOn(kind.split(':')[0]!)) return false;
  return !widget.reads.length || hasKind(widget.reads[0]!);
}

const isMeasured = (kind: string, fields: readonly string[]) =>
  (listOf(`items:${kind}`) as readonly Record<string, unknown>[]).some((item) =>
    fields.some((field) => item[field] != null),
  );
const standardFor = (kind: string) =>
  inside()?.catalog.find(
    (plugin) => plugin.standard && !isOn(plugin.id) && [...plugin.provides, ...plugin.details].includes(kind),
  );

export type Standing =
  | { state: 'ready' }
  | { state: 'off'; plugin: PluginEntry }
  | { state: 'waiting' | 'failed'; plugin: PluginEntry; fault?: string };
const ready: Standing = { state: 'ready' };
export function useStanding(widget: Pick<Widget, 'reads' | 'measures'> | undefined): Standing {
  const kind = widget?.reads[0];
  const measures = widget?.measures;
  const { items } = useItems(measures && kind ? kind : 'machine');
  const amount = useDoc('kinds')?.find((one) => one.id === kind)?.count ?? 0;
  const connections = useList('connections');
  const plugins = useList('plugins');
  const may = useMay('plugins');
  return useMemo(() => {
    const standard = kind && measures && items.length > 0 && !isMeasured(kind, measures) && standardFor(kind);
    if (standard) return { state: 'off', plugin: standard };
    if (amount > 0 || !may) return ready;
    const from = kind ? providersOf(kind).filter((plugin) => plugin.connect && !plugin.connect.optional) : [];
    if (!kind || !isReady('connections') || !from.length || from.length < providersOf(kind).length) return ready;
    const own = connections.filter((connection) => from.some((plugin) => plugin.id === connection.plugin));
    if (own.some(({ state }) => state === 'connected' || state === 'connecting')) return ready;
    const failed = own.find(({ state }) => state === 'failed');
    if (failed)
      return { state: 'failed', plugin: from.find((plugin) => plugin.id === failed.plugin)!, fault: failed.fault };
    return { state: 'waiting', plugin: from[0]! };
  }, [kind, measures, items, amount, connections, plugins, may]);
}
