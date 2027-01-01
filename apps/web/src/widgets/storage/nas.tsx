import { Meter } from '../../dither/charts';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import { share } from '../../live/lab';
import { Icon } from '../../ui/icon';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Foot } from '../parts';

export const nasOf = <M extends { id: string; shape?: string }>(
  machines: readonly M[],
  pools: readonly { machine?: string; size: number }[],
  source?: string,
): M | undefined => {
  const sizeOf = ({ id }: M) => pools.filter(({ machine }) => machine === id).reduce((sum, { size }) => sum + size, 0);
  const own = machines.filter((one) => one.shape === 'nas');
  const best = (a: M, b: M) => sizeOf(b) - sizeOf(a);
  return machines.find(({ id }) => id === source) ?? own.sort(best)[0];
};
const SHORT = 6;
export default function Nas({ size, source }: FaceProps) {
  const format = useFormat();
  const { items: machines } = useItems('machine');
  const { items: allPools, state } = useItems('pool');
  const { items: allDisks } = useItems('disk');
  const small = size === '1x1';
  const nas = nasOf(machines, allPools, source);
  const pools = nas ? allPools.filter((pool) => pool.machine === nas.id) : allPools;
  const disks = allDisks.filter((disk) => (nas ? disk.machine === nas.id : disk.pool !== undefined));
  if (!nas && !pools.length)
    return (
      <Face icon="drive" title="NAS">
        {state !== 'loading' && <Empty>No NAS found</Empty>}
      </Face>
    );
  const title = nas?.name ?? (pools.length === 1 ? pools[0]!.name : 'Storage pools');
  if (nas && nas.state !== 'online')
    return (
      <Face icon="drive" title={title}>
        <Big
          value={nas.state === 'offline' ? 'Offline' : nas.state === 'starting' ? 'Starting' : 'Stopped'}
          size={small ? 30 : undefined}
          tone={nas.state === 'offline' ? 'bad' : undefined}
        />
        {nas.since !== undefined && <p className={small ? 'under' : 'amount'}>since {format.since(nas.since)}</p>}
      </Face>
    );
  const used = pools.length ? pools.reduce((sum, pool) => sum + pool.used, 0) : nas?.diskUsed;
  const total = pools.length ? pools.reduce((sum, pool) => sum + pool.size, 0) : nas?.diskSize;
  const part = share(used, total);
  const heat =
    nas?.temperature ??
    disks.reduce<number | undefined>(
      (high, { temperature }) => (temperature === undefined ? high : Math.max(high ?? temperature, temperature)),
      undefined,
    );
  const illPool = pools.find((pool) => pool.state !== 'healthy');
  const broken = disks.filter((disk) => disk.state === 'failed').length;
  const worn = disks.filter((disk) => disk.state === 'degraded').length;
  const known = disks.filter((disk) => disk.state !== undefined).length;
  const health = illPool ? (
    <span className={illPool.state === 'rebuilding' ? 'warn-text' : 'bad'}>
      {illPool.state === 'rebuilding'
        ? `Rebuilding${illPool.progress === undefined ? '' : `, ${Math.round(illPool.progress)}%`}`
        : illPool.state === 'degraded'
          ? 'Pool degraded'
          : 'Pool failed'}
    </span>
  ) : broken ? (
    <span className="bad">{format.plural(broken, 'disk')} failed</span>
  ) : worn ? (
    <span className="warn-text">{format.plural(worn, 'disk')} degraded</span>
  ) : known ? (
    `${format.plural(known, 'disk')} healthy`
  ) : pools.length ? (
    'Healthy'
  ) : undefined;
  return (
    <Face
      icon={<Icon name="drive" size={14} weight={1.9} />}
      title={title}
      aside={heat === undefined || (small && title.length > SHORT) ? undefined : format.temperature(heat)}
    >
      <Big value={part === undefined ? '–' : Math.round(part)} unit={small ? '%' : '% used'} />
      {!small && used !== undefined && total !== undefined && (
        <p className="amount tab">
          {format.bytes(used)} of {format.bytes(total)}
        </p>
      )}
      <Meter value={(part ?? 0) / 100} className="bar" />
      <Foot left={health} />
    </Face>
  );
}
