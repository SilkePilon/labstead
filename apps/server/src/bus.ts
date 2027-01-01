import type { Bus, Core, Events } from './core.ts';

export const createBus = (core: Core): Bus => {
  const log = core.log('bus');
  const listeners = new Map<keyof Events, Set<(data: never) => void>>();
  return {
    on(event, run) {
      const set = listeners.get(event) ?? new Set();
      listeners.set(event, set.add(run as (data: never) => void));
      return () => set.delete(run as (data: never) => void);
    },
    emit(event, data) {
      for (const run of [...(listeners.get(event) ?? [])]) {
        try {
          (run as (data: Events[typeof event]) => void)(data);
        } catch (error) {
          log.error('A listener failed', { event, error });
        }
      }
    },
  };
};
