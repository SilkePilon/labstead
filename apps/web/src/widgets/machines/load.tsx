import { useState } from 'react';
import { Area } from '../../dither/charts';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import { whole } from '../../live/lab';
import { periods, useSeriesOf } from '../../live/series';
import { valueAt } from '../../open/period';
import { opener } from '../../ui/act';
import { ItemMark } from '../../ui/mark';
import { Name } from '../../ui/name';
import type { FaceProps } from '../kit';
import { Empty, Face } from '../parts';
import { pickMachines } from './lib';

const ROWS = 7;
const POINTS = 180;
export default function Load({ id }: FaceProps) {
  const format = useFormat();
  const [hover, setHover] = useState<number | null>(null);
  const { items, state } = useItems('machine');
  const shown = pickMachines(items, ROWS).map(({ machine }) => machine);
  const series = useSeriesOf(
    shown.map((machine) => ({ kind: 'machine', id: machine.id, field: 'cpu' })),
    'day',
    POINTS,
  );
  const top = Math.max(30, ...series.values.flatMap((values) => values.map((value) => value ?? 0))) * 1.08;
  const at = opener(id);
  return (
    <Face
      icon="cpu"
      title="Load by machine"
      aside={hover === null ? 'Last 24 hours' : format.at(series.from + (series.to - series.from) * hover, periods.day)}
    >
      <ul className="lanes tight">
        {shown.map((machine, i) => {
          const { from, go } = at(machine.id, { name: 'machine', id: machine.id });
          const values = series.values[i] ?? [];
          const on = machine.state === 'online';
          return (
            <li key={machine.id}>
              <button
                type="button"
                className="lane"
                aria-label={`Open ${machine.name}`}
                onClick={(event) => {
                  event.stopPropagation();
                  go();
                }}
              >
                <ItemMark item={machine} size={30} from={from} />
                <b className="cut">
                  <Name>{machine.name}</Name>
                </b>
                <Area values={values} top={top} hover={hover} onHover={setHover} className="lane-plot" />
                <span className={`tab${!on && machine.state === 'offline' ? ' bad' : ''}`}>
                  {hover !== null
                    ? whole(valueAt(values, hover))
                    : on
                      ? whole(machine.cpu)
                      : machine.state === 'offline'
                        ? 'Off'
                        : '–'}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {!items.length && state !== 'loading' && <Empty>No machines found</Empty>}
    </Face>
  );
}
