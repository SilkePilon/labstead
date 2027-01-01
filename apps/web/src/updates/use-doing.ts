import type { Waiting } from '@labstead/protocol';
import { useTask } from '../live/hooks';
import { doingOf } from './words';

export function useDoing({ state, steps, task, fix }: Waiting) {
  const now = useTask(task);
  if (fix?.state === 'busy') return 'Preparing the fix…';
  if (state !== 'installing' && state !== 'rollingBack') return undefined;
  return (now?.state === 'busy' && now.steps.at(-1)?.text) || doingOf(steps);
}
