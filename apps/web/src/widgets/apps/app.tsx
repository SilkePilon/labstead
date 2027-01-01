import { LiveGraph } from '../../dither/charts';
import { useFormat, useMinute } from '../../format';
import { useLiveField } from '../../live/feed';
import { useItem, useItems } from '../../live/hooks';
import { Logo } from '../../ui/logo';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Under } from '../parts';

const BAD = '#e05a65';
export default function App({ size, source }: FaceProps) {
  const format = useFormat();
  useMinute();
  const { item: app, state } = useItem('app', source);
  const stats = useItems('stat')
    .items.filter((stat) => stat.app === source)
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  const { feed } = useLiveField('app', app?.id, 'cpu', app?.cpu, 0.05);
  const small = size === '1x1';
  if (!app)
    return (
      <Face icon="package" title="App">
        {state !== 'loading' && <Empty>{source ? 'App not found' : 'No app selected'}</Empty>}
      </Face>
    );
  const say = (stat: (typeof stats)[number]) =>
    [format.parts.count(stat.value).join(''), stat.unit ?? stat.name.toLowerCase()] as const;
  const amountOf = (bytes: number) => {
    const [value, unit] = format.memory(bytes).split(' ');
    return [value!, `${unit} memory`] as const;
  };
  const [main, next] = stats;
  const metric = main ? say(main) : app.memory === undefined ? undefined : amountOf(app.memory);
  const down = app.state === 'down';
  const stopped = app.state === 'stopped';
  const restarts = app.restarts ? format.plural(app.restarts, 'restart') : undefined;
  return (
    <Face
      icon={<Logo name={app.logo} label={app.name} size={18} />}
      title={app.name}
      aside={small ? undefined : down || stopped ? restarts : next ? say(next).join(' ') : undefined}
      className="app-face"
    >
      {down || stopped ? (
        <>
          <Big value={down ? 'Down' : 'Stopped'} size={small ? 34 : undefined} />
          {app.since !== undefined &&
            (small ? (
              <Under>{app.problem ?? `since ${format.since(app.since)}`}</Under>
            ) : (
              <p className="amount">since {format.since(app.since)}</p>
            ))}
          {down && <LiveGraph feed={feed} tone={BAD} className="ground low" />}
        </>
      ) : app.state === 'starting' || !metric ? (
        <>
          <Big value={app.state === 'starting' ? 'Starting' : 'Running'} size={small ? 28 : undefined} />
          <LiveGraph feed={feed} className="ground low" />
        </>
      ) : (
        <>
          <Big value={metric[0]} unit={small ? undefined : metric[1]} />
          {small && <p className="under cut">{metric[1]}</p>}
          <LiveGraph feed={feed} className="ground low" />
        </>
      )}
    </Face>
  );
}
