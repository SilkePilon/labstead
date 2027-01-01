import type { Task } from '@labstead/protocol';
import { useEffect, useState } from 'react';
import { Meter } from '../dither/charts';
import { useFormat } from '../format';
import { faultOf, run } from '../live/call';
import { useTasks } from '../live/hooks';
import { type AnyItem, actionsFor, type ItemOf, type Offer } from '../live/kinds';
import { Icon } from '../ui/icon';

type App = ItemOf<'app'>;
const AT_ONCE = 4;
const SURE = 5000;
interface Job {
  action: Offer;
  total: number;
  sent: string[];
  faults: { app: string; text: string }[];
  left: number;
}
const over: ReadonlySet<Task['state']> = new Set(['done', 'failed', 'declined', 'stopped']);

export function Several({ apps, actions }: { apps: App[]; actions: Offer[] }) {
  const format = useFormat();
  const tasks = useTasks();
  const [job, setJob] = useState<Job | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  useEffect(() => {
    if (!sure) return;
    const timer = setTimeout(() => setSure(null), SURE);
    return () => clearTimeout(timer);
  }, [sure]);

  const fits = (action: Offer) =>
    apps.filter((app) => actionsFor(app as unknown as AnyItem).some(({ id }) => id === action.id));
  const begin = async (action: Offer) => {
    const queue = fits(action);
    setSure(null);
    setJob({ action, total: queue.length, sent: [], faults: [], left: queue.length });
    const next = async (): Promise<void> => {
      const app = queue.shift();
      if (!app) return;
      try {
        const task = await run('actions.run', { action: action.id, kind: 'app', id: app.id, input: {} });
        setJob((now) => now && { ...now, sent: [...now.sent, task.id], left: now.left - 1 });
      } catch (error) {
        setJob(
          (now) =>
            now && { ...now, faults: [...now.faults, { app: app.name, text: faultOf(error) }], left: now.left - 1 },
        );
      }
      return next();
    };
    await Promise.all(Array.from({ length: AT_ONCE }, next));
  };

  if (job) {
    const own = job.sent.map((id) => tasks.find((task) => task.id === id));
    const ended = own.filter((task) => !task || over.has(task.state));
    const waits = own.filter((task) => task?.state === 'approval').length;
    const faults = [
      ...job.faults,
      ...own.flatMap((task) =>
        task && task.state !== 'done' && over.has(task.state)
          ? [{ app: task.on?.name ?? '', text: task.fault ?? 'Stopped' }]
          : [],
      ),
    ];
    const done = ended.length + job.faults.length;
    const finished = !job.left && done === job.total;
    return (
      <div className="pend several-run">
        <div className="pend-act">
          <span className="pend-note" data-state="busy">
            <Icon name={finished ? (faults.length ? 'alert' : 'check') : 'sync'} size={17} />
            <span className="cut">
              {job.action.name}: {done - faults.length} of {job.total} done
              {waits > 0 && `, ${waits} pending approval`}
              {faults.length > 0 && (
                <span className="bad" title={faults.map(({ app, text }) => `${app}: ${text}`).join('\n')}>
                  , {faults.length} failed: {faults[0]!.app}, {faults[0]!.text}
                </span>
              )}
            </span>
          </span>
          {(finished || waits === job.total - done) && (
            <button type="button" className="act main" onClick={() => setJob(null)}>
              OK
            </button>
          )}
        </div>
        <Meter value={done / Math.max(1, job.total)} rows={2} />
      </div>
    );
  }
  const asked = actions.find(({ id }) => id === sure);
  return (
    <div className="pend">
      <div className="pend-act">
        <span className="pend-note">
          {asked ? `${asked.name} ${format.plural(fits(asked).length, 'app')}?` : format.plural(apps.length, 'app')}
        </span>
        {asked ? (
          <>
            <button type="button" className="up-quiet" onClick={() => setSure(null)}>
              Cancel
            </button>
            <button type="button" className="act main" onClick={() => void begin(asked)}>
              {asked.name}
            </button>
          </>
        ) : (
          actions.map((action) => {
            const count = fits(action).length;
            return (
              <button
                key={action.id}
                type="button"
                className="act"
                disabled={!count}
                onClick={() => setSure(action.id)}
              >
                {action.name}
                {count < apps.length && count > 0 ? ` ${count}` : ''}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
