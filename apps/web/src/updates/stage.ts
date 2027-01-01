import type { UpdateStep } from '@labstead/protocol';

export const isQueued = (steps: readonly UpdateStep[]) =>
  steps.length > 0 && steps.every(({ state }) => state === 'waiting');
export const stageOf = (steps: readonly UpdateStep[]) => {
  if (isQueued(steps)) return -1;
  const at = steps.findIndex(({ state }) => state !== 'done');
  return at < 0 ? steps.length : at;
};
