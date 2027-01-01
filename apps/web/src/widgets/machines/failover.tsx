import { useState } from 'react';
import { spanOf } from '../../state/boards';
import { openView } from '../../state/ui';
import { ItemMark } from '../../ui/mark';
import type { FaceProps } from '../kit';
import { Empty, Face } from '../parts';
import { FallColumns } from './falling';
import { useFailover, verdictOf } from './use-failover';

const MOST = 7;
export default function Failover({ id, size }: FaceProps) {
  const [pick, setPick] = useState<string | null>(null);
  const [kept, setKept] = useState<string | null>(null);
  const failing = useFailover();
  const [, h] = spanOf(size);
  if (!failing.possible)
    return (
      <Face icon="server" title="Failover">
        {failing.state !== 'loading' && <Empty>Apps cannot move to another machine</Empty>}
      </Face>
    );
  const shown =
    failing.machines.length > MOST
      ? [...failing.machines].sort((a, b) => (b.memoryUsed ?? 0) - (a.memoryUsed ?? 0)).slice(0, MOST)
      : failing.machines;
  const [title, note] = verdictOf(failing, pick);
  return (
    <Face icon="server" title="Failover">
      <div className="verdict">
        <p>
          <b className="cut">{title}</b>
          <span className="cut">{note}</span>
        </p>
      </div>
      {h === 1 ? (
        <ul className="fall-row" onPointerLeave={() => setPick(null)}>
          {shown.map((machine) => (
            <li key={machine.id}>
              <button
                type="button"
                aria-pressed={pick === machine.id}
                aria-label={`Simulate failure of ${machine.name}`}
                onPointerEnter={(event) => event.pointerType === 'mouse' && setPick(machine.id)}
                onClick={(event) => {
                  event.stopPropagation();
                  openView({ name: 'failover', id: machine.id }, `${id}/${machine.id}`);
                }}
              >
                <ItemMark item={machine} size={34} from={`${id}/${machine.id}`} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <FallColumns
          failing={failing}
          machines={shown}
          pick={pick}
          onPick={setPick}
          kept={kept}
          onKeep={setKept}
          id={id}
          size={28}
          bare
        />
      )}
    </Face>
  );
}
