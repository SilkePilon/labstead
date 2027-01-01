import type { Connection, PluginEntry } from '@labstead/protocol';
import { useList } from '../live/hooks';
import { useInside } from '../live/session';

export interface Channel {
  id: string;
  name: string;
  plugin?: PluginEntry;
  ready: boolean;
}
const SHOWN = 7;
export function useChannels(chosen: readonly string[]) {
  const connections = useList('connections');
  const states = useList('plugins');
  const catalog = useInside((boot) => boot.catalog, null) ?? [];
  const isOn = (id: string) => states.some((state) => state.id === id && state.on);
  const isReady = ({ state }: Connection) => state === 'connected' || state === 'connecting';
  const channels = catalog
    .filter(({ notifies }) => notifies)
    .flatMap((plugin): Channel[] => {
      const own = isOn(plugin.id) ? connections.filter((one) => one.plugin === plugin.id && isReady(one)) : [];
      if (own.length > 1 && !chosen.includes(plugin.id))
        return own.map(({ id, name }) => ({ id, name, plugin, ready: true }));
      return [{ id: plugin.id, name: plugin.name, plugin, ready: own.length > 0 }];
    })
    .sort((a, b) => Number(b.ready) - Number(a.ready));
  const all: Channel[] = [{ id: 'push', name: 'Push', ready: true }, ...channels];
  return {
    shown: all.slice(0, Math.max(SHOWN, all.filter(({ ready }) => ready).length)),
    active: all.filter(({ id, ready }) => ready && chosen.includes(id)),
  };
}
