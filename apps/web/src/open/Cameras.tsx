import { useState } from 'react';
import { Bars } from '../dither/charts';
import { HOUR, useFormat, useMinute } from '../format';
import { useAction } from '../live/action';
import type { ItemOf } from '../live/kinds';
import { Chip } from '../ui/act';
import { Icon } from '../ui/icon';
import { Switch } from '../ui/light';
import { useCameras } from '../widgets/home/use-cameras';
import { useOffers } from '../widgets/machines/lib';
import { useMany } from './many';
import { Frame } from './Sheet';

type Camera = ItemOf<'camera'>;
function Record({ camera }: { camera: Camera }) {
  const offer = useOffers(camera).get(camera.recording ? 'stopRecord' : 'record');
  const work = useAction(offer?.id ?? 'record', camera);
  const busy = work.phase === 'asking' || work.phase === 'busy' || work.phase === 'approval';
  if (camera.recording === undefined) return null;
  if (!offer) return <span className="quiet">{camera.recording ? 'Recording' : 'Not recording'}</span>;
  return (
    <label className="line compact" title={work.fault}>
      <b>Record</b>
      <Switch
        checked={busy ? !camera.recording : camera.recording}
        disabled={busy}
        onCheckedChange={work.run}
        aria-label={`Record ${camera.name}`}
      />
    </label>
  );
}
function Line({
  camera,
  count,
  hours,
  from,
}: {
  camera: Camera;
  count?: number;
  hours: (number | null)[];
  from: number;
}) {
  const format = useFormat();
  const [hover, setHover] = useState<number | null>(null);
  const offline = camera.state === 'offline';
  const types = [...(camera.byType ?? [])].sort((a, b) => b.count - a.count);
  const text =
    hover === null
      ? camera.detectedAt === undefined
        ? 'No detections'
        : `Last detection ${format.past(camera.detectedAt)}`
      : `${hours[hover] ?? 0} between ${format.clock(from + hover * HOUR)} and ${format.clock(from + (hover + 1) * HOUR)}`;
  return (
    <li>
      <div className="camera-top">
        <Chip icon="video" size={42} />
        <span className="text">
          <b className="cut">{camera.name}</b>
          <span className={`cut tab${offline ? ' bad' : ''}`}>{offline ? 'Offline' : text}</span>
        </span>
        <Record camera={camera} />
      </div>
      {count !== undefined && (
        <div className="camera-day">
          <dl className="watch-facts tab">
            <div>
              <dt>Today</dt>
              <dd>{count}</dd>
            </div>
            {types.slice(0, 4).map((one) => (
              <div key={one.type}>
                <dt>{one.type}</dt>
                <dd>{one.count}</dd>
              </div>
            ))}
          </dl>
          {hours.length > 0 && (
            <Bars
              className="camera-bars"
              stacks={hours.map((value, i) => ({ key: String(i), parts: [{ value: value ?? 0, tone: 'tint' }] }))}
              hover={hover}
              onHover={setHover}
            />
          )}
        </div>
      )}
    </li>
  );
}
export default function Cameras() {
  const format = useFormat();
  useMinute();
  const { list, state, loading, offline, total, known, from, countOf, hoursOf } = useCameras();
  const many = useMany(list, 'cameras', ({ name }) => name);
  return (
    <Frame
      loading={loading}
      lead={<Icon name="video" size={18} />}
      title="Cameras"
      note={
        offline.length ? (
          <span className="bad">{offline.length} offline</span>
        ) : known ? (
          `${format.plural(total, 'detection')} today`
        ) : undefined
      }
      bar={many.bar}
    >
      <ul className="watch">
        {many.list.map((camera) => (
          <Line key={camera.id} camera={camera} count={countOf(camera.id)} hours={hoursOf(camera.id)} from={from} />
        ))}
      </ul>
      {!list.length && state !== 'loading' && <p className="none">No cameras found</p>}
      {many.end}
    </Frame>
  );
}
