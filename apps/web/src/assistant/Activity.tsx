import { useFormat, useMinute } from '../format';
import { saveSettings, useMay, useSettings } from '../live/hooks';
import { Frame } from '../open/Sheet';
import { pushView } from '../state/ui';
import { Icon } from '../ui/icon';
import { Switch } from '../ui/light';
import { ApprovalCard } from './Cards';
import { type Run, useRuns, words } from './reports';
import './assistant.css';

const icons = { busy: 'sync', approval: 'clock', done: 'check', failed: 'failed' } as const;
const summary = ({ report, state }: Run) => {
  const text = report?.text
    .split(/\n\s*\n/)
    .slice(1)
    .join(' ')
    .trim();
  return text || report?.text || words[state];
};
export default function Activity() {
  const format = useFormat();
  useMinute();
  const runs = useRuns();
  const asked = runs.filter((run) => !run.report && run.task);
  const may = useMay('access');
  const { investigate } = useSettings().assistant;
  return (
    <Frame lead={<Icon name="ai" size={18} />} title="Assistant" note="Investigations and approvals">
      {may && (
        <label className="line compact">
          <span>
            <b>Investigate outages</b>
            <span>At most 5 times a day</span>
          </span>
          <Switch
            checked={investigate}
            onCheckedChange={(on) => void saveSettings({ assistant: { investigate: on } }).catch(() => {})}
            aria-label="Investigate outages"
          />
        </label>
      )}
      {asked.length > 0 && (
        <div className="activity-asks">
          {asked.map(({ task }) => (
            <ApprovalCard key={task!.id} id={task!.id} diffs={[]} />
          ))}
        </div>
      )}
      <div className="rows">
        {runs
          .filter((run) => run.report)
          .map((run) => (
            <button
              key={run.id}
              type="button"
              className="row tall"
              onClick={() => pushView({ name: 'report', id: run.id })}
            >
              <span className="chip">
                <Icon name={icons[run.state]} />
              </span>
              <span className="text">
                <b className="cut">{run.title}</b>
                <span className="two">{summary(run)}</span>
              </span>
              <span className="quiet tab">
                {run.state === 'busy' ? 'Running' : run.state === 'approval' ? words.approval : format.ago(run.time)}
              </span>
            </button>
          ))}
      </div>
      {!runs.length && <p className="none">No activity yet</p>}
    </Frame>
  );
}
