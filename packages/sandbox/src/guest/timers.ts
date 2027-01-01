import { emit } from './raw.ts';
import { here, type Scope, timers } from './scope.ts';

const MAX_DELAY = 2 ** 31 - 1;
let last = 0;

export function startTimer(scope: Scope, run: () => void, ms: unknown): number {
  if (scope.ended) throw scope.ended;
  const delay = Math.min(Math.max(Number(ms) || 0, 0), MAX_DELAY);
  const id = ++last;
  emit('timer', id, scope.id, delay);
  timers.set(id, { scope, run });
  scope.timers.add(id);
  return id;
}

export function fireTimer(id: number): void {
  const timer = timers.get(id);
  if (!timer) return;
  timers.delete(id);
  timer.scope.timers.delete(id);
  timer.run();
}

export function setTimeout(run: (...args: unknown[]) => void, ms?: number, ...args: unknown[]): number {
  if (typeof run !== 'function') throw new TypeError('setTimeout needs a function');
  return startTimer(here(), () => run(...args), ms);
}

export function clearTimeout(id?: number): void {
  const timer = id === undefined ? undefined : timers.get(id);
  if (!timer || id === undefined) return;
  timers.delete(id);
  timer.scope.timers.delete(id);
  emit('untimer', id);
}
