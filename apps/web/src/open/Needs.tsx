import type { Issue } from '@labstead/protocol';
import { useState } from 'react';
import { MuteMenu } from '../alerts/MuteMenu';
import { mute, useMutes } from '../alerts/mute';
import { Button } from '../components/arc/button/button';
import { DAY, type Format, useFormat, useMinute } from '../format';
import { faultOf } from '../live/call';
import { useCall, useIssues, useList, useMay } from '../live/hooks';
import { pushView } from '../state/ui';
import { Act, Go, Task, Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { IssueAct, IssueMark, viewOfIssue } from './issue';
import { Frame } from './Sheet';
import '../alerts/alerts.css';

const ENDED = 4;
const ended = (issue: Issue, format: Format) =>
  `Ended ${format.past(issue.ended!)} after ${format.lasted(issue.ended! - issue.since)}`;

export const Ended = ({ issue, format }: { issue: Issue; format: Format }) => (
  <Task
    go={issue.kind && issue.on ? () => pushView(viewOfIssue(issue)) : undefined}
    lead={<IssueMark issue={issue} />}
    title={issue.title}
    note={ended(issue, format)}
  />
);

export default function Needs() {
  const format = useFormat();
  useMinute();
  const may = useMay('alerts');
  const { issues, state } = useIssues();
  const muted = useList('issues').filter((issue) => issue.muted && !issue.ended);
  const { all } = useMutes();
  const past = useCall('issues.past', { days: 7, limit: ENDED + 1 }, { every: 60_000 }).data ?? [];
  const [fault, setFault] = useState('');
  const send = (id: string | null, length: number | null) =>
    mute(id, length).then(
      () => setFault(''),
      (error) => setFault(faultOf(error)),
    );
  const until = all && (all - Date.now() > DAY ? format.date(all) : format.clock(all));
  const note = fault
    ? fault
    : all
      ? `Alerts are muted until ${until}`
      : issues.length || state === 'loading'
        ? undefined
        : 'No open issues';
  const head = may && (
    <>
      {all ? (
        <Button size="sm" variant="secondary" onClick={() => void send(null, null)}>
          <Icon name="bell" /> Unmute alerts
        </Button>
      ) : (
        <MuteMenu onPick={(length) => void send(null, length)}>
          <Button size="sm" variant="secondary">
            <Icon name="mute" /> Mute alerts
          </Button>
        </MuteMenu>
      )}
    </>
  );
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="bell" size={18} />}
      title="Needs attention"
      note={note && <span className={fault ? 'bad' : undefined}>{note}</span>}
      actions={head}
    >
      <Tasks open className="roomy">
        {issues.map((issue) => {
          const go = () => pushView(viewOfIssue(issue));
          return (
            <Task
              key={issue.id}
              go={go}
              lead={<IssueMark issue={issue} />}
              title={issue.title}
              note={issue.why}
              side={format.age(issue.since)}
              act={
                <>
                  {may && (
                    <MuteMenu onPick={(length) => void send(issue.id, length)}>
                      <Button
                        size="sm"
                        variant="ghost"
                        iconOnly
                        className="mute-one"
                        aria-label={`Mute ${issue.title}`}
                      >
                        <Icon name="mute" size={16} />
                      </Button>
                    </MuteMenu>
                  )}
                  <IssueAct issue={issue} go={go} />
                </>
              }
            />
          );
        })}
      </Tasks>
      {!issues.length && state !== 'loading' && <p className="none">No open issues</p>}
      {muted.length > 0 && (
        <>
          <h3 className="sub">Muted</h3>
          <Tasks open>
            {muted.map((issue) => (
              <Task
                key={issue.id}
                tone="off"
                go={() => pushView(viewOfIssue(issue))}
                lead={<IssueMark issue={issue} />}
                title={issue.title}
                note={issue.why}
                act={may && <Act id={`unmute-${issue.id}`} label="Unmute" start={() => mute(issue.id, null)} />}
              />
            ))}
          </Tasks>
        </>
      )}
      {past.length > 0 && (
        <>
          <h3 className="sub">
            Ended
            {past.length > ENDED && (
              <span className="ended-all">
                <Go label="Show all" run={() => pushView({ name: 'alerts' })} />
              </span>
            )}
          </h3>
          <Tasks open>
            {past.slice(0, ENDED).map((issue) => (
              <Ended key={issue.id} issue={issue} format={format} />
            ))}
          </Tasks>
        </>
      )}
    </Frame>
  );
}
