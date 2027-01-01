import { useMemo } from 'react';
import { faultOf } from '../live/call';
import { entryOf } from '../live/topics';
import { turnPlugin, useCatalog, useStates } from '../plugins/use-plugins';
import { trip } from './trip';

export function useStandard() {
  const catalog = useCatalog();
  const states = useStates();
  const without = trip.use((now) => now.without);
  const list = useMemo(() => catalog.filter((plugin) => plugin.standard), [catalog]);
  const isOn = (id: string) => !without.includes(id);
  return {
    list,
    isOn,
    turn(id: string, on: boolean) {
      trip.set((now) => ({ fault: '', without: on ? now.without.filter((one) => one !== id) : [...now.without, id] }));
      if (!on && states.get(id)?.on) turnPlugin(id, false).catch((error) => trip.set({ fault: faultOf(error) }));
    },
    async start() {
      for (const { id } of list) if (isOn(id) && !entryOf('plugins', id)?.on) await turnPlugin(id, true);
    },
  };
}
