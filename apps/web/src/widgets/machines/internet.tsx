import { Duo, LiveGraph } from '../../dither/charts';
import { useFormat } from '../../format';
import { useLiveField } from '../../live/feed';
import { useItems } from '../../live/hooks';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Pair } from '../parts';
import { useOutages } from './use-outages';

export default function Internet({ size, style }: FaceProps) {
  const format = useFormat();
  const { items, state } = useItems('internet');
  const internet = items[0];
  const online = internet?.state === 'online';
  const live = (value: number | undefined) => (online ? value : undefined);
  const lag = useLiveField('internet', internet?.id, 'latency', live(internet?.latency), 15);
  const down = useLiveField('internet', internet?.id, 'download', live(internet?.download), 1e5);
  const up = useLiveField('internet', internet?.id, 'upload', live(internet?.upload), 1e5);
  const outage = useOutages(1)[0];
  const small = size === '1x1';
  const traffic = style === 'traffic';
  const head = traffic
    ? ({ icon: 'swap', title: 'Traffic' } as const)
    : ({ icon: 'globe', title: 'Internet' } as const);
  if (!internet) return <Face {...head}>{state !== 'loading' && <Empty>No internet data</Empty>}</Face>;
  if (!online)
    return (
      <Face {...head} title="Internet">
        <Big value="Offline" size={small ? 30 : undefined} tone="bad" />
        {internet.since !== undefined && (
          <p className={small ? 'under' : 'amount'}>since {format.since(internet.since)}</p>
        )}
      </Face>
    );
  if (traffic) {
    if (down.now === null && up.now === null)
      return (
        <Face {...head}>
          <Empty>No traffic data</Empty>
        </Face>
      );
    const [value, unit] = format.parts.speed(down.now ?? 0);
    return (
      <Face {...head} aside={small ? undefined : 'Last minute'}>
        <Big value={Math.round(Number(value))} unit={small ? unit : `${unit} down`} />
        {!small && (
          <div className="pairs">
            <Pair label="Up" value={format.speed(up.now ?? 0)} />
          </div>
        )}
        <Duo up={up.feed} down={down.feed} className="ground" />
      </Face>
    );
  }
  const rates =
    down.now === null || up.now === null ? undefined : `↓ ${format.speed(down.now)}  ↑ ${format.speed(up.now)}`;
  return (
    <Face {...head} className="wide-aside" aside={small ? undefined : rates}>
      <Big value={lag.now === null ? '–' : Math.round(lag.now)} unit="ms" />
      {!small && outage && (
        <div className="pairs">
          <Pair label="Last outage" value={format.day(outage.at)} />
        </div>
      )}
      <LiveGraph feed={lag.feed} className="ground" />
    </Face>
  );
}
