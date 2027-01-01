import { useItem } from '../live/hooks';
import { pushView, type View } from '../state/ui';
import { Chip, Go } from '../ui/act';
import { Icon } from '../ui/icon';
import { AppMark } from '../ui/logo';
import { useSources } from '../widgets/source';
import { Measured } from './measured';
import { Frame } from './Sheet';

export default function StatView({ id }: View) {
  const { item, state } = useItem('stat', id);
  const { of } = useSources([]);
  const app = item && of(item);
  if (!item)
    return (
      <Frame loading={state === 'loading'} lead={<Icon name="chart" size={18} />} title="Statistic">
        <p className="none">{state === 'loading' ? 'Loading…' : 'Statistic not found'}</p>
      </Frame>
    );
  const logo = item.logo ?? app?.logo;
  const whole = Number.isInteger(item.value);
  return (
    <Measured
      kind="stat"
      id={item.id}
      lead={logo ? <AppMark name={logo} label={app?.name ?? item.name} size={42} /> : <Chip icon="chart" size={42} />}
      title={item.name}
      note={app?.name}
      now={item.value}
      read={(value) => [(whole ? Math.round(value) : +value.toFixed(2)).toLocaleString('en-US'), item.unit ?? '']}
      facts={[]}
    >
      {app?.app && (
        <p className="stat-link">
          <Go label={`View ${app.name}`} run={() => pushView({ name: 'app', id: app.id })} />
        </p>
      )}
    </Measured>
  );
}
