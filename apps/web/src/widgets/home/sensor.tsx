import { Area } from '../../dither/charts';
import { useFormat, useMinute } from '../../format';
import { useItems } from '../../live/hooks';
import { useSeries } from '../../live/series';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Pair, Under } from '../parts';
import { readingOf, type Sensor, sensorIcon } from './sensors';

const POINTS = 100;
function Shown({ sensor, small }: { sensor: Sensor; small: boolean }) {
  const format = useFormat();
  useMinute();
  const [value, unit] = readingOf(sensor, format);
  const measured = sensor.value !== undefined;
  const { values } = useSeries('sensor', measured ? sensor.id : undefined, 'value', 'day', POINTS);
  const known = values.filter((one) => one !== null);
  const low = Math.min(...known);
  const high = Math.max(...known);
  const offline = sensor.state === 'offline';
  const alarm = (sensor.type === 'water' || sensor.type === 'smoke') && sensor.active;
  const under = offline
    ? 'Offline'
    : !measured && sensor.changedAt !== undefined
      ? `Since ${format.since(sensor.changedAt)}`
      : (sensor.room ?? '');
  const spread = high - low || 1;
  const textOf = (one: number) => readingOf(sensor, format, one).join('');
  return (
    <Face icon={sensorIcon[sensor.type]} title={sensor.name}>
      <Big
        value={value}
        unit={unit}
        size={value.length > 5 ? 32 : unit ? undefined : 36}
        tone={alarm ? 'bad' : undefined}
      />
      <Under tone={offline ? 'warn' : undefined}>{under}</Under>
      {!small && known.length > 1 && (
        <div className="pairs">
          <Pair label="Lowest" value={textOf(low)} />
          <Pair label="Highest" value={textOf(high)} />
        </div>
      )}
      {known.length > 1 && (
        <Area
          values={values.map((one) => (one === null ? null : one - low + spread * 0.35))}
          top={spread * 1.6}
          className={small ? 'ground low' : 'ground'}
        />
      )}
    </Face>
  );
}
export default function SensorCard({ source, size }: FaceProps) {
  const { items, state } = useItems('sensor');
  const sensor = source === undefined ? items[0] : items.find(({ id }) => id === source);
  if (sensor) return <Shown key={sensor.id} sensor={sensor} small={size === '1x1'} />;
  return (
    <Face icon="thermometer" title="Sensor">
      {state !== 'loading' && <Empty>Not found</Empty>}
    </Face>
  );
}
