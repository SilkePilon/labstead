import type { Issue } from '@labstead/protocol';
import { useFormat } from '../../format';
import { briefTitle } from '../../lib/brief';
import { useCall, useIssues, useItem, useSettings } from '../../live/hooks';
import type { AnyItem } from '../../live/kinds';
import { IssueAct, IssueMark, viewOfIssue } from '../../open/issue';
import { spanOf } from '../../state/boards';
import { openView } from '../../state/ui';
import { opener, Task, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, FootAct, Under } from '../parts';

const MOST_PAST = 10;
const useBrief = (issue: Issue | undefined) => {
  const item = useItem(issue?.kind ?? '', issue?.on).item as AnyItem | undefined;
  const app = useItem('app', issue?.app ?? item?.app).item;
  return issue ? briefTitle(issue.title, item?.name, app?.name) : undefined;
};
interface NeedProps {
  issue: Issue;
  from: string;
  go: () => void;
}
function Past({ issue, from, go }: NeedProps) {
  const format = useFormat();
  return (
    <Task
      go={go}
      tone="off"
      lead={<IssueMark issue={issue} from={from} />}
      title={useBrief(issue)!}
      note={`Ended ${format.past(issue.ended!)}`}
    />
  );
}
function Need({ issue, from, go }: NeedProps) {
  return (
    <Task
      go={go}
      lead={<IssueMark issue={issue} from={from} />}
      title={useBrief(issue)!}
      note={issue.why}
      act={<IssueAct issue={issue} go={go} />}
    />
  );
}

export default function Needs({ id, size }: FaceProps) {
  const { issues } = useIssues();
  const muted = (useSettings().alerts.muted ?? 0) > Date.now();
  const [w, h] = spanOf(size);
  const ended = useCall('issues.past', w > 1 ? { days: 7, limit: MOST_PAST } : null, { every: 60_000 });
  const at = opener(id);
  const first = issues[0];
  const brief = useBrief(first);
  if (w === 1)
    return (
      <Face icon="bell" title="Needs attention">
        <Big value={issues.length} unit="open" />
        <Under>{brief?.replace(/ failed$/, '') ?? 'No open issues'}</Under>
        {first && (
          <FootAct>
            <IssueAct issue={first} go={() => openView(viewOfIssue(first), id)} />
          </FootAct>
        )}
      </Face>
    );
  const count = h === 2 ? 5 : 2;
  const past = (ended.data ?? []).filter((one) => !issues.some(({ id: open }) => open === one.id));
  const rest = past.slice(0, Math.max(0, count - issues.length));
  const airy = Math.min(issues.length + rest.length, count) <= (h === 2 ? 3 : 2);
  return (
    <Face icon="bell" title="Needs attention" aside={muted ? 'Alerts muted' : issues.length || undefined}>
      <Tasks rows={count} className={airy ? 'airy' : undefined}>
        {issues.slice(0, count).map((issue) => (
          <Need key={issue.id} issue={issue} {...at(issue.id, viewOfIssue(issue))} />
        ))}
        {rest.map((issue) => (
          <Past key={issue.id + issue.ended} issue={issue} {...at(issue.id, { name: 'alerts' })} />
        ))}
      </Tasks>
      {!issues.length && !rest.length && <Empty>No open issues</Empty>}
    </Face>
  );
}
