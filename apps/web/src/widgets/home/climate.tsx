import { useMemo } from 'react';
import { Area } from '../../dither/charts';
import { type Format, useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import { useSeriesOf } from '../../live/series';
import { opener } from '../../ui/act';
import type { FaceProps } from '../kit';
import { Empty, Face } from '../parts';
import { inDegrees, type Sensor } from './sensors';
import { LAST } from './use-lights';

interface Room {
  name: string;
  warm?: Sensor;
  humid?: Sensor;
}
const placeOf = ({ room, name }: Sensor) => room ?? name;
export const roomsOf = (sensors: readonly Sensor[]): Room[] => {
  const rooms = new Map<string, Room>();
  for (const sensor of sensors.toSorted((a, b) => (a.order ?? LAST) - (b.order ?? LAST))) {
    if ((sensor.type !== 'temperature' && sensor.type !== 'humidity') || sensor.value === undefined) continue;
    const name = placeOf(sensor);
    const room = rooms.get(name) ?? { name };
    if (sensor.type === 'temperature') room.warm ??= sensor;
    else room.humid ??= sensor;
    rooms.set(name, room);
  }
  const orderOf = ({ warm, humid }: Room) => (warm ?? humid)?.order ?? LAST;
  return [...rooms.values()].sort(
    (a, b) =>
      Number(b.warm !== undefined) - Number(a.warm !== undefined) ||
      orderOf(a) - orderOf(b) ||
      a.name.localeCompare(b.name),
  );
};
const warmth = ({ warm }: Room, format: Format) =>
  warm && `${inDegrees(warm.value!, warm.unit, format).toFixed(1)}${format.degree.slice(0, 1)}`;
const damp = ({ humid }: Room) => humid && `${Math.round(humid.value!)}%`;

const POINTS = 60;
export default function Climate({ id, size }: FaceProps) {
  const format = useFormat();
  const { items, state } = useItems('sensor');
  const rooms = useMemo(() => roomsOf(items), [items]);
  const large = size === '2x2';
  const shown = rooms.slice(0, large ? 6 : 4);
  const at = opener(id);
  const { values } = useSeriesOf(
    large ? shown.flatMap(({ warm, humid }) => ({ kind: 'sensor', id: (warm ?? humid)!.id, field: 'value' })) : [],
    'day',
    POINTS,
  );
  if (!rooms.length)
    return (
      <Face icon="thermometer" title="Climate">
        {state !== 'loading' && <Empty>No temperature sensors</Empty>}
      </Face>
    );
  return (
    <Face icon="thermometer" title="Climate" aside={large ? 'Last 24 hours' : undefined}>
      <ul className={`cells${large ? ' tall' : ''}`}>
        {shown.map((room, i) => {
          const sensor = (room.warm ?? room.humid)!;
          const { from, go } = at(sensor.id, { name: 'sensor', id: sensor.id });
          const line = values[i] ?? [];
          const known = line.filter((one) => one !== null);
          const low = Math.min(...known);
          const spread = Math.max(...known) - low || 1;
          return (
            <li key={room.name} data-from={from}>
              <button
                type="button"
                aria-label={`Open ${room.name}`}
                onClick={(event) => {
                  event.stopPropagation();
                  go();
                }}
              >
                <span className="cut">{room.name}</span>
                {large && known.length > 1 && (
                  <Area
                    values={line.map((one) => (one === null ? null : one - low + spread * 0.3))}
                    top={spread * 1.5}
                    className="cells-plot"
                  />
                )}
                <b className="tab">{warmth(room, format) ?? damp(room)}</b>
                <small className="tab">{room.warm ? damp(room) : ''}</small>
              </button>
            </li>
          );
        })}
      </ul>
    </Face>
  );
}
