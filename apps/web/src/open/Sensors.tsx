import { useMemo } from 'react';
import { useFormat, useMinute } from '../format';
import { useItems } from '../live/hooks';
import { pushView } from '../state/ui';
import { Chip, Task, Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { useBatteries } from '../widgets/home/batteries';
import { readingText, type Sensor, sensorIcon, wordOf } from '../widgets/home/sensors';
import { useMany } from './many';
import { Frame } from './Sheet';

const groups: [name: string, types: Sensor['type'][]][] = [
  ['Doors and alarms', ['door', 'lock', 'alarm', 'water', 'smoke']],
  ['Temperature', ['temperature']],
  ['Humidity', ['humidity']],
  ['Air quality', ['air']],
  ['Motion', ['motion']],
  ['Power', ['power']],
  ['Brightness', ['light']],
  ['Other', ['other']],
];
const groupOf = ({ type }: Sensor) => groups.findIndex(([, types]) => types.includes(type));
export default function Sensors() {
  const format = useFormat();
  useMinute();
  const { items, state } = useItems('sensor');
  const { low, limit } = useBatteries();
  const sorted = useMemo(
    () =>
      [...items].sort(
        (a, b) =>
          groupOf(a) - groupOf(b) ||
          Number(b.active ?? false) - Number(a.active ?? false) ||
          a.name.localeCompare(b.name, 'en', { numeric: true }),
      ),
    [items],
  );
  const many = useMany(sorted, 'sensors', ({ name, room = '' }) => `${name} ${room}`);
  const lineOf = (sensor: Sensor) => {
    const { battery, state: now, changedAt, room } = sensor;
    const alarm = Boolean(sensor.active) && (sensor.type === 'water' || sensor.type === 'smoke');
    const since = sensor.value === undefined && changedAt !== undefined && `since ${format.since(changedAt)}`;
    return (
      <Task
        key={sensor.id}
        go={() => pushView({ name: 'sensor', id: sensor.id })}
        lead={<Chip icon={sensorIcon[sensor.type]} />}
        title={sensor.name}
        tone={alarm ? 'bad' : now === 'offline' ? 'off' : undefined}
        note={[room, since].filter(Boolean).join(', ')}
        side={
          <span className="sensor-side">
            {battery !== undefined && (
              <span className={battery < limit ? 'warn-text' : undefined}>
                <Icon name="battery" size={15} /> {Math.round(battery)}%
              </span>
            )}
            <b>
              {now === 'offline'
                ? 'Offline'
                : sensor.value === undefined
                  ? wordOf(sensor)
                  : readingText(sensor, format)}
            </b>
          </span>
        }
      />
    );
  };
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="thermometer" size={18} />}
      title="Sensors"
      note={
        items.length
          ? [format.plural(items.length, 'sensor'), low && `${low} low ${low === 1 ? 'battery' : 'batteries'}`]
              .filter(Boolean)
              .join(', ')
          : undefined
      }
      bar={many.bar}
    >
      {[...Map.groupBy(many.list, groupOf)].map(([at, sensors]) => (
        <section key={at}>
          <h3 className="sub">{groups[at]![0]}</h3>
          <Tasks open className="slim">
            {sensors.map(lineOf)}
          </Tasks>
        </section>
      ))}
      {!items.length && state !== 'loading' && <p className="none">No sensors found</p>}
      {many.end}
    </Frame>
  );
}
