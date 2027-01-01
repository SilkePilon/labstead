import type { Report, Task } from '@labstead/protocol';
import { useMemo } from 'react';
import { useList, useTasks } from '../live/hooks';

export interface Run {
  id: string;
  title: string;
  time: number;
  state: Report['state'];
  report?: Report;
  task?: Task;
}
const DAY = 86_400_000;
export function useRuns(): Run[] {
  const reports = useList('reports');
  const tasks = useTasks();
  return useMemo(() => {
    const own = new Set(reports.flatMap((report) => report.task ?? []));
    const asked = tasks
      .filter((task) => task.by.kind === 'assistant' && task.state === 'approval' && !own.has(task.id))
      .map(
        (task): Run => ({
          id: `task-${task.id}`,
          title: task.on && !task.what.includes(task.on.name) ? `${task.what} ${task.on.name}` : task.what,
          time: task.started,
          state: 'approval',
          task,
        }),
      );
    const written = reports.map((report): Run => {
      const task = report.task ? tasks.find((one) => one.id === report.task) : undefined;
      return {
        id: report.id,
        title: report.title,
        time: report.time,
        state: report.state,
        report,
        ...(task ? { task } : {}),
      };
    });
    const rank = ({ state, time }: Run) =>
      (state === 'approval' ? 2 : state === 'busy' ? 1 : 0) * 1000 * DAY * 365 + time;
    return [...asked, ...written].sort((a, b) => rank(b) - rank(a));
  }, [reports, tasks]);
}
export const words: Record<Report['state'], string> = {
  busy: 'Investigating…',
  approval: 'Pending approval',
  done: 'Completed',
  failed: 'Failed',
};
