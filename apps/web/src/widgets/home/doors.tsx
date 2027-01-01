import { useFormat, useMinute } from '../../format';
import { useItems } from '../../live/hooks';
import { spanOf } from '../../state/boards';
import { Chip, opener, Task, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Under } from '../parts';
import { type Sensor, sensorIcon, wordOf } from './sensors';

const kinds: ReadonlySet<Sensor['type']> = new Set(['door', 'lock', 'alarm', 'water', 'smoke']);
const isAlarm = ({ type, active }: Sensor) => (type === 'water' || type === 'smoke') && Boolean(active);
const rank = (sensor: Sensor) => (isAlarm(sensor) ? 0 : sensor.active ? 1 : sensor.type === 'door' ? 2 : 3);
export function SensorRow({
  sensor,
  from,
  size,
  go,
}: {
  sensor: Sensor;
  from?: string;
  size?: number;
  go?: () => void;
}) {
  const format = useFormat();
  const word = wordOf(sensor);
  return (
    <Task
      go={go}
      lead={<Chip icon={sensorIcon[sensor.type]} from={from} size={size} />}
      title={sensor.name}
      tone={isAlarm(sensor) ? 'bad' : sensor.state === 'offline' ? 'off' : undefined}
      note={sensor.active && sensor.changedAt !== undefined ? `Since ${format.since(sensor.changedAt)}` : sensor.room}
      side={sensor.state === 'offline' ? 'Offline' : sensor.active ? <b className="lit-word">{word}</b> : word}
    />
  );
}
export default function Doors({ id, size }: FaceProps) {
  useMinute();
  const { items, state } = useItems('sensor');
  const list = items
    .filter(({ type, active }) => kinds.has(type) && active !== undefined)
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  const alarms = list.filter(isAlarm);
  const open = list.filter((sensor) => sensor.type === 'door' && sensor.active);
  const unlocked = list.filter((sensor) => sensor.type === 'lock' && sensor.active);
  const [w, h] = spanOf(size);
  const at = opener(id);
  const head = { icon: alarms.length ? 'alert' : 'door', title: 'Doors and alarms' } as const;
  if (!list.length)
    return (
      <Face {...head} title={w === 1 ? 'Doors' : head.title}>
        {state !== 'loading' && <Empty>No door sensors</Empty>}
      </Face>
    );
  if (w === 1)
    return (
      <Face {...head} title="Doors">
        {alarms.length ? (
          <Big value={wordOf(alarms[0]!)} size={36} tone="bad" />
        ) : open.length ? (
          <Big value={open.length} unit="open" />
        ) : unlocked.length ? (
          <Big value={unlocked.length} unit="unlocked" />
        ) : (
          <Big value="Closed" size={34} />
        )}
        <Under>
          {(alarms[0] ?? open[0] ?? unlocked[0])?.name ??
            (list.length === 1 ? list[0]!.name : `${list.length} sensors`)}
        </Under>
      </Face>
    );
  const count = h === 2 ? 5 : 2;
  return (
    <Face
      {...head}
      aside={
        alarms.length ? (
          <span className="bad">{wordOf(alarms[0]!)}</span>
        ) : open.length ? (
          `${open.length} open`
        ) : unlocked.length ? (
          `${unlocked.length} unlocked`
        ) : (
          'All closed'
        )
      }
    >
      <Tasks rows={count}>
        {list.slice(0, count).map((sensor) => (
          <SensorRow key={sensor.id} sensor={sensor} {...at(sensor.id, { name: 'sensor', id: sensor.id })} />
        ))}
      </Tasks>
    </Face>
  );
}
