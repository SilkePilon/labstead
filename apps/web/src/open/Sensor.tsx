import { useFormat, useMinute } from '../format';
import { useItem } from '../live/hooks';
import type { View } from '../state/ui';
import { Chip } from '../ui/act';
import { Icon } from '../ui/icon';
import { readingOf, sensorIcon, wordOf } from '../widgets/home/sensors';
import { Measured } from './measured';
import { Frame } from './Sheet';

export default function SensorView({ id }: View) {
  const format = useFormat();
  useMinute();
  const { item, state } = useItem('sensor', id);
  if (!item)
    return (
      <Frame loading={state === 'loading'} lead={<Icon name="thermometer" size={18} />} title="Sensor">
        <p className="none">{state === 'loading' ? 'Loading…' : 'Sensor not found'}</p>
      </Frame>
    );
  const word = item.value === undefined && item.active !== undefined ? wordOf(item) : undefined;
  return (
    <Measured
      kind="sensor"
      id={item.id}
      lead={<Chip icon={sensorIcon[item.type]} size={42} />}
      title={item.name}
      note={item.state === 'offline' ? 'Offline' : (word ?? 'Online')}
      now={item.value}
      read={(value) => readingOf(item, format, value)}
      facts={[
        ['State', word],
        ['Room', item.room],
        ['Battery', item.battery === undefined ? undefined : format.percent(item.battery)],
        ['Last change', item.changedAt === undefined ? undefined : format.ago(item.changedAt)],
      ]}
    />
  );
}
