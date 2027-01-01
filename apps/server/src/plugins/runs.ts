import type { Actor } from '../core.ts';
import type { Runner } from './runner.ts';

export interface Run {
  runner: Runner;
  actor: Actor | undefined;
  opening: boolean;
}

export const createRuns = () => {
  const open = new Map<number, Run>();
  let last = 0;
  return {
    begin(run: Run): { scope: { run: number }; end(): void } {
      const id = ++last;
      open.set(id, run);
      return { scope: { run: id }, end: () => open.delete(id) };
    },
    of: (scope: unknown): Run | undefined => open.get(Number((scope as { run?: unknown } | null)?.run)),
    size: () => open.size,
  };
};
export type Runs = ReturnType<typeof createRuns>;
