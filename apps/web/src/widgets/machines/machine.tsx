import { LiveGraph } from '../../dither/charts';
import { useFormat, useMinute } from '../../format';
import { useLiveField } from '../../live/feed';
import { useItem } from '../../live/hooks';
import { share, whole } from '../../live/lab';
import { MachineLogo } from '../../ui/logo';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Pair, Under } from '../parts';

const LONG_NAME = 11;
const words = { offline: 'Offline', stopped: 'Stopped', starting: 'Starting' } as const;
export default function Machine({ size, source }: FaceProps) {
  const format = useFormat();
  useMinute();
  const { item: machine, state } = useItem('machine', source);
  const { now, feed } = useLiveField(
    'machine',
    machine?.id,
    'cpu',
    machine?.state === 'online' ? machine.cpu : undefined,
    20,
  );
  const small = size === '1x1';
  if (!machine)
    return (
      <Face icon="server" title="Machine">
        {state !== 'loading' && <Empty>{source ? 'Machine not found' : 'No machine selected'}</Empty>}
      </Face>
    );
  const { temperature, since } = machine;
  const roomy = !small || machine.name.length <= LONG_NAME;
  const heat =
    !roomy || temperature === undefined || machine.state !== 'online'
      ? undefined
      : !small
        ? format.temperature(temperature)
        : format.degrees(temperature) < 100
          ? `${format.degrees(temperature)}°`
          : undefined;
  return (
    <Face icon={<MachineLogo machine={machine} />} title={machine.name} aside={heat} className="app-face">
      {machine.state !== 'online' ? (
        <>
          <Big
            value={words[machine.state]}
            size={small ? 30 : undefined}
            tone={machine.state === 'offline' ? 'bad' : undefined}
          />
          {since !== undefined &&
            (small ? (
              <Under>since {format.since(since)}</Under>
            ) : (
              <p className="amount">since {format.since(since)}</p>
            ))}
        </>
      ) : (
        <>
          <Big value={now === null ? '–' : Math.round(now)} unit={small ? '%' : '% CPU'} />
          {small ? (
            <Under>{whole(share(machine.memoryUsed, machine.memorySize))} memory</Under>
          ) : (
            <div className="pairs">
              <Pair label="Memory" value={whole(share(machine.memoryUsed, machine.memorySize))} />
              {machine.diskSize && <Pair label="Disk" value={whole(share(machine.diskUsed, machine.diskSize))} />}
            </div>
          )}
          <LiveGraph feed={feed} className={small ? 'ground low' : 'ground'} />
        </>
      )}
    </Face>
  );
}
