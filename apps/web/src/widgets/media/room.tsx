import { Meter } from '../../dither/charts';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Foot } from '../parts';
import { useDownloads } from './use-downloads';

const AMBER = '#e5a95e';
export default function Room({ size }: FaceProps) {
  const format = useFormat();
  const { left } = useDownloads();
  const folders = useItems('folder');
  const volumes = useItems('volume');
  const pools = useItems('pool');
  const small = size === '1x1';
  const folder = folders.items.find(({ type, volume }) => type === 'downloads' && volume !== undefined);
  const volume = folder && volumes.items.find(({ id }) => id === folder.volume);
  const pool = volume?.pool === undefined ? undefined : pools.items.find(({ id }) => id === volume.pool);
  const disk = volume?.size !== undefined && volume.used !== undefined ? volume : pool;
  if (disk?.size === undefined || disk.used === undefined) {
    const loading = [folders, volumes].some(({ state }) => state === 'loading');
    return (
      <Face icon="drive" title="Download space">
        {!loading && <Empty>No download folder found</Empty>}
      </Face>
    );
  }
  const free = Math.max(0, disk.size - disk.used);
  const short = left > free;
  const [value, unit] = format.parts.bytes(free);
  return (
    <Face icon="drive" title="Download space" aside={small ? undefined : disk.name}>
      <Big value={Number(value) >= 10 ? Math.round(Number(value)) : value} unit={small ? unit : `${unit} free`} />
      <Meter value={disk.used / disk.size} tone={short ? AMBER : undefined} className="bar" />
      <Foot
        left={
          <span className={small && short ? 'warn-text' : undefined}>
            {small && short ? 'Insufficient' : left ? `${format.bytes(left)} queued` : 'None queued'}
          </span>
        }
        right={
          small ? undefined : (
            <span className={short ? 'warn-text' : undefined}>{short ? 'Insufficient' : 'Sufficient'}</span>
          )
        }
      />
    </Face>
  );
}
