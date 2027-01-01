import type { Task } from '@labstead/protocol';
import { useEffect } from 'react';
import { signal } from '../state/signal';
import { faultOf, run } from './call';
import { useTask, useTasks } from './hooks';

export type Phase = 'idle' | 'asking' | 'approval' | 'busy' | 'done' | 'failed';
interface Work {
  phase: Phase;
  task?: string;
  fault?: string;
  since: number;
}
const works = signal<{ of: Record<string, Work> }>({ of: {} });
const idle: Work = { phase: 'idle', since: -Infinity };
const mark = (key: string, work: Omit<Work, 'since'>) =>
  works.set(({ of }) => ({ of: { ...of, [key]: { ...work, since: performance.now() } } }));
const DONE_MS = 2600;

const phases: Record<Task['state'], Phase> = {
  waiting: 'busy',
  approval: 'approval',
  busy: 'busy',
  done: 'done',
  failed: 'failed',
  declined: 'failed',
  stopped: 'failed',
};
const endings: Partial<Record<Task['state'], string>> = { declined: 'Declined', stopped: 'Stopped' };

export interface Running extends Work {
  text?: string;
  run: () => void;
}
export function useWork(key: string, start: () => Promise<Task | unknown>, other?: Task): Running {
  const own = works.use(({ of }) => of[key]) ?? idle;
  const task = useTask(own.task) ?? (own.phase === 'idle' ? other : undefined);
  const phase = task ? phases[task.state] : own.phase;
  useEffect(() => {
    if (own.task && task && phase !== own.phase)
      mark(key, { phase, task: own.task, fault: task.fault ?? endings[task.state] });
  }, [phase, own.phase, own.task]);
  useEffect(() => {
    if (own.phase !== 'done') return;
    const timer = setTimeout(() => mark(key, { phase: 'idle' }), DONE_MS - (performance.now() - own.since));
    return () => clearTimeout(timer);
  }, [own.phase, own.since]);
  return {
    ...own,
    phase,
    text: task?.steps.at(-1)?.text,
    fault: own.fault ?? task?.fault,
    run() {
      if (phase === 'asking' || phase === 'busy' || phase === 'approval') return;
      mark(key, { phase: 'asking' });
      start().then(
        (answer) => {
          const begun = answer && typeof answer === 'object' && 'steps' in answer ? (answer as Task) : undefined;
          mark(key, begun ? { phase: phases[begun.state], task: begun.id, fault: begun.fault } : { phase: 'done' });
        },
        (error) => mark(key, { phase: 'failed', fault: faultOf(error) }),
      );
    },
  };
}

const live: ReadonlySet<Task['state']> = new Set(['waiting', 'approval', 'busy']);
export function useAction(
  action: string,
  on?: { kind: string; id: string },
  input: Record<string, unknown> = {},
): Running {
  const other = useTasks().find(
    (task) => task.action === action && task.on?.id === on?.id && task.on?.kind === on?.kind && live.has(task.state),
  );
  return useWork(
    `${action} ${on ? `${on.kind}/${on.id}` : ''}`,
    () => run('actions.run', { action, ...(on && { kind: on.kind, id: on.id }), input }),
    other,
  );
}
