import { Meter } from '../../dither/charts';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import { share, whole } from '../../live/lab';
import { opener } from '../../ui/act';
import { ItemMark } from '../../ui/mark';
import { Name } from '../../ui/name';
import type { FaceProps } from '../kit';
import { Empty, Face } from '../parts';
import { machineWords, pickMachines } from './lib';

const ROWS = 7;
export default function Machines({ id }: FaceProps) {
  const format = useFormat();
  const { items, state } = useItems('machine');
  const at = opener(id);
  const off = items.filter((machine) => machine.state === 'offline').length;
  const shown = pickMachines(items, ROWS);
  return (
    <Face
      icon="server"
      title="Machines"
      aside={
        off ? (
          <span className="bad">{off} offline</span>
        ) : items.length ? (
          `${items.filter((machine) => machine.state === 'online').length} online`
        ) : undefined
      }
    >
      <ul className="fleet">
        {shown.map(({ machine, inside }) => {
          const { from, go } = at(machine.id, { name: 'machine', id: machine.id });
          const on = machine.state === 'online';
          return (
            <li key={machine.id} className={inside ? 'guest' : undefined}>
              <button
                type="button"
                aria-label={`Open ${machine.name}`}
                onClick={(event) => {
                  event.stopPropagation();
                  go();
                }}
              >
                <ItemMark item={machine} size={inside ? 28 : 34} from={from} />
                <span className="fleet-name">
                  <b className="cut">
                    <Name>{machine.name}</Name>
                  </b>
                  <span className={`tab${machine.state === 'offline' ? ' bad' : ''}`}>
                    {!on
                      ? machineWords[machine.state]
                      : machine.temperature === undefined
                        ? whole(machine.cpu)
                        : format.temperature(machine.temperature)}
                  </span>
                </span>
                <Meter value={on ? (machine.cpu ?? 0) / 100 : 0} rows={3} />
                <Meter value={on ? (share(machine.memoryUsed, machine.memorySize) ?? 0) / 100 : 0} rows={3} />
              </button>
            </li>
          );
        })}
      </ul>
      {!items.length && state === 'ready' && <Empty>No machines found</Empty>}
    </Face>
  );
}
