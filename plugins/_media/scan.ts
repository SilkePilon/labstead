import type { Any } from './api.ts';

const SPELL = 60_000;

export type Steps<T> = AsyncGenerator<void, T, Any>;

export function inSteps<T>(every: number, work: (lab: Any) => Steps<T>) {
  let running: Steps<T> | undefined;
  let next = 0;
  return {
    again: () => {
      next = 0;
    },
    read: async (lab: Any): Promise<T | undefined> => {
      if (!running && Date.now() < next) return undefined;
      const until = Date.now() + SPELL;
      const steps = running ?? work(lab);
      running = undefined;
      for (;;) {
        const step = await steps.next(lab);
        if (step.done) {
          next = Date.now() + every;
          return step.value;
        }
        if (Date.now() > until) {
          running = steps;
          return undefined;
        }
      }
    },
  };
}
