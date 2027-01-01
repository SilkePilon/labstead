import type { TalkPart } from '@labstead/protocol';
import { Button } from '../components/arc/button/button';
import { useFormat } from '../format';
import { useIssues, useList, useTask } from '../live/hooks';
import { Frame } from '../open/Sheet';
import { pushView, type View } from '../state/ui';
import { Icon, isIcon } from '../ui/icon';
import { Changes, Decide, Progress } from './Cards';
import { words } from './reports';
import './assistant.css';

const only = <T extends TalkPart['type']>(parts: TalkPart[], type: T) =>
  parts.filter((part): part is Extract<TalkPart, { type: T }> => part.type === type);

export default function ReportView({ id }: View) {
  const format = useFormat();
  const report = useList('reports').find((one) => one.id === id);
  const task = useTask(report?.task);
  const { issues } = useIssues();
  const issue = issues.find((one) => one.id === report?.issue);
  if (!report)
    return (
      <Frame lead={<Icon name="ai" size={18} />} title="Report">
        <p className="none">Not available</p>
      </Frame>
    );
  const parts = report.parts ?? [];
  const steps = only(parts, 'step');
  const [lead = '', ...rest] = report.text.split(/\n\s*\n/);
  const named = lead.replace(/\.$/, '') === report.title;
  const target =
    issue?.kind && issue.on ? { name: issue.kind, id: issue.on } : task?.on && { name: task.on.kind, id: task.on.id };
  return (
    <Frame
      className="report"
      lead={<Icon name="ai" size={18} />}
      title={report.title}
      note={report.state === 'busy' ? words.busy : `${words[report.state]}, ${format.past(report.time)}`}
      actions={
        target && (
          <Button size="sm" variant="secondary" onClick={() => pushView(target)}>
            Open {issue?.kind ?? task!.on!.kind}
          </Button>
        )
      }
      foot={task && (task.state === 'approval' ? <Decide task={task} /> : <Progress task={task} />)}
    >
      {report.text && (
        <div className="turn-text">
          {!(named && rest.length) && <p className="turn-lead">{lead}</p>}
          {rest.map((text, i) => (
            <p key={i}>{text}</p>
          ))}
        </div>
      )}
      {task && only(parts, 'diff').length > 0 && (
        <section>
          <h3 className="sub">{task.what}</h3>
          <Changes diffs={only(parts, 'diff')} />
        </section>
      )}
      {steps.length > 0 && (
        <section>
          <h3 className="sub">Checked</h3>
          <ul className="turn-list">
            {steps.map((step, i) => (
              <li key={i}>
                <Icon name={isIcon(step.icon) ? step.icon : 'check'} size={15} />
                {step.text}
              </li>
            ))}
          </ul>
        </section>
      )}
      {report.state === 'busy' && !report.text && <p className="none">{words.busy}</p>}
    </Frame>
  );
}
