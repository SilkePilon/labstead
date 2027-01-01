import type { UpdateTarget } from '@labstead/protocol';
import { Tooltip } from '../components/arc/tooltip/tooltip';
import { useItems, useTask } from '../live/hooks';
import { Icon } from '../ui/icon';
import { Mark } from './Marks';

const MOST = 9;
export function Fleet({
  machines,
  task,
  state,
}: {
  machines: readonly string[];
  task?: string;
  state: 'before' | 'going' | 'done';
}) {
  const { items } = useItems('machine');
  const steps = useTask(task)?.steps ?? [];
  const list = machines.map((id): UpdateTarget => {
    const found = items.find((machine) => machine.id === id);
    return { kind: 'machine', id, name: found?.name ?? id, ...(found?.logo && { logo: found.logo }) };
  });
  const named = (text: string) =>
    list.findLastIndex(
      ({ id, name }) =>
        text.split(/[\s…,.]+/).some((word) => word.toLowerCase() === id.toLowerCase()) || text.includes(name),
    );
  const at = Math.max(-1, ...steps.map(({ text }) => named(text)));
  const going = state === 'going';
  const ready = going ? Math.max(0, at) : state === 'done' ? list.length : 0;
  const note =
    state === 'done'
      ? 'All updated'
      : going && at >= 0
        ? `${ready} updated`
        : list.length === 1
          ? list[0]!.name
          : 'One at a time';
  return (
    <div className="files">
      <section className="file">
        <div className="file-head">
          <Icon name="server" size={16} />
          <b>
            {list.length} {list.length === 1 ? 'machine' : 'machines'}
          </b>
          <span className="cut">{note}</span>
          <span className="up-fleet">
            {list.slice(0, MOST).map((target, i) => (
              <Tooltip key={target.id} content={target.name}>
                <span>
                  <Mark
                    target={target}
                    size={26}
                    busy={going && (at < 0 || i === at)}
                    done={state === 'done' || (going && i < ready)}
                  />
                </span>
              </Tooltip>
            ))}
            {list.length > MOST && <span className="up-more-marks tab">+{list.length - MOST}</span>}
          </span>
        </div>
      </section>
    </div>
  );
}
