import { useFormat, useMinute } from '../../format';
import { spanOf } from '../../state/boards';
import { Go, opener, Task, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { Empty, Face } from '../parts';
import { ChangeMark } from './marks';
import { titleOf, useChanges } from './use-changes';

export default function Changes({ id, size }: FaceProps) {
  const format = useFormat();
  useMinute();
  const { list, state, appOf, broke } = useChanges();
  const count = spanOf(size)[1] === 1 ? 2 : 5;
  const at = opener(id);
  const shown = list.slice(0, count);
  const branches = new Set(shown.flatMap(({ branch }) => branch ?? []));
  return (
    <Face icon="commit" title="Changes" aside={branches.size === 1 ? [...branches][0] : undefined}>
      <Tasks rows={count}>
        {shown.map((change) => {
          const app = appOf(change);
          const issue = broke.get(change.id);
          const { from, go } = at(
            change.id,
            issue ? { name: 'fix', id: issue.id } : { name: 'changes', id: change.id },
          );
          return (
            <Task
              key={change.id}
              go={go}
              lead={<ChangeMark change={change} app={app} from={from} />}
              title={titleOf(change, app)}
              tone={issue ? 'bad' : undefined}
              note={issue ? 'Caused an outage' : change.undoneAt ? 'Rolled back' : change.author}
              side={issue ? undefined : format.age(change.at)}
              act={issue ? <Go label="Review fix" run={go} /> : undefined}
            />
          );
        })}
      </Tasks>
      {!list.length && state !== 'loading' && <Empty>No changes yet</Empty>}
    </Face>
  );
}
