import { Working } from '../dither/busy';
import { useFormat, useMinute } from '../format';
import { spanOf } from '../state/boards';
import { openView } from '../state/ui';
import { Go, Task, Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import type { FaceProps } from '../widgets/kit';
import { Big, Empty, Face, FootAct, Under } from '../widgets/parts';
import { type Run, useRuns, words } from './reports';

export const viewOf = (run: Run) => (run.report ? { name: 'report', id: run.report.id } : { name: 'assistant' });

export default function Card({ id, size }: FaceProps) {
  const format = useFormat();
  useMinute();
  const runs = useRuns();
  const waiting = runs.filter((run) => run.state === 'approval');
  const busy = runs.filter((run) => run.state === 'busy').length;
  const [wide, high] = spanOf(size);
  if (wide === 1)
    return (
      <Face icon="ai" title="Assistant">
        <Big value={waiting.length} unit="pending" />
        <Under>{waiting[0]?.title ?? 'No pending approvals'}</Under>
        {waiting[0] && (
          <FootAct>
            <Go label="Review" run={() => openView(viewOf(waiting[0]!), id)} />
          </FootAct>
        )}
      </Face>
    );
  const count = high === 1 ? 2 : 5;
  return (
    <Face
      icon="ai"
      title="Assistant"
      aside={busy ? `${busy} running` : waiting.length ? `${waiting.length} pending` : undefined}
    >
      {runs.length ? (
        <Tasks rows={count}>
          {runs.slice(0, count).map((run) => {
            const from = `${id}/${run.id}`;
            const go = () => openView(viewOf(run), from);
            return (
              <Task
                key={run.id}
                go={go}
                lead={
                  <span className="app-card" data-from={from} style={{ width: 36 }}>
                    {run.state === 'busy' && <Working />}
                    <Icon name={run.state === 'failed' ? 'failed' : 'ai'} size={17} />
                  </span>
                }
                title={run.title}
                note={words[run.state]}
                side={run.state === 'approval' ? undefined : run.state === 'busy' ? 'Now' : format.age(run.time)}
                act={run.state === 'approval' ? <Go label="Review" run={go} /> : undefined}
              />
            );
          })}
        </Tasks>
      ) : (
        <Empty>No activity yet</Empty>
      )}
    </Face>
  );
}
