import { useSyncExternalStore } from 'react';

export type Patch<T> = Partial<T> | ((now: T) => Partial<T>);
export interface Signal<T> {
  get: () => T;
  set: (next: Patch<T>) => void;
  listen: (run: () => void) => () => void;
  use: <R>(pick: (now: T) => R) => R;
}

export function signal<T extends object>(first: T): Signal<T> {
  let now = first;
  const listeners = new Set<() => void>();
  const listen = (run: () => void) => {
    listeners.add(run);
    return () => void listeners.delete(run);
  };
  return {
    get: () => now,
    set(next) {
      now = { ...now, ...(typeof next === 'function' ? next(now) : next) };
      for (const run of [...listeners]) run();
    },
    listen,
    use: (pick) => useSyncExternalStore(listen, () => pick(now)),
  };
}
