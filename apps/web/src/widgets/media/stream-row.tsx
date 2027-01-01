import { useEffect, useMemo, useReducer } from 'react';
import { Working } from '../../dither/busy';
import { Meter } from '../../dither/charts';
import { useLiveValue } from '../../live/feed';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { serverNow } from '../../live/time';
import { Icon } from '../../ui/icon';
import { clockSpan } from '../short';
import { type Source, Sourced, useSources } from '../source';
import { screenIcon } from './sorts';

export type Stream = ItemOf<'stream'>;
const FLOOR = 500_000;
export function useStreams() {
  const { items, state } = useItems('stream');
  const sources = useSources(items);
  const list = useMemo(
    () => [...items].sort((a, b) => Number(a.paused ?? false) - Number(b.paused ?? false) || a.id.localeCompare(b.id)),
    [items],
  );
  const known = items.some(({ bandwidth }) => bandwidth !== undefined);
  const rate = items.reduce((sum, { bandwidth = 0 }) => sum + bandwidth, 0);
  const { feed } = useLiveValue('streams bandwidth', state === 'ready' ? rate : null, {
    past: items.map(({ id }) => ({ kind: 'stream', id, field: 'bandwidth' })),
    floor: FLOOR,
  });
  return { list, rate: known ? rate : undefined, feed, state, sources };
}
export const whoOf = ({ user, device }: Stream) =>
  user && device ? `${user} on ${device}` : (user ?? device ?? 'Unknown user');
export const howOf = ({ paused, method, quality }: Stream) =>
  paused ? 'Paused' : method === 'transcoding' ? 'Transcoding' : (quality ?? (method && 'Direct play'));

export function StreamMark({
  stream,
  source,
  size,
  from,
}: {
  stream: Stream;
  source?: Source;
  size: number;
  from?: string;
}) {
  return (
    <Sourced source={source}>
      <span className="app-card" data-from={from} style={{ width: size }}>
        {stream.method === 'transcoding' && !stream.paused && <Working />}
        <Icon name={screenIcon(stream.screen)} size={Math.round(size * 0.48)} />
      </span>
    </Sourced>
  );
}
function Place({ stream }: { stream: Stream }) {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (stream.paused) return;
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [stream.paused]);
  const { position, length } = stream;
  if (position === undefined) return null;
  const passed = stream.paused ? 0 : Math.max(0, serverNow() - stream.seen);
  const at = Math.min(length ?? Number.POSITIVE_INFINITY, position + passed);
  return (
    <span className="stream-time tab">
      <span>{clockSpan(at)}</span>
      {length ? <Meter value={at / length} rows={3} /> : <span />}
      <span>{length ? clockSpan(length) : ''}</span>
    </span>
  );
}
export function StreamRow({ stream, source }: { stream: Stream; source?: Source }) {
  return (
    <div className="stream">
      <StreamMark stream={stream} source={source} size={44} />
      <span className="text">
        <b className="cut">{stream.name}</b>
        <span className="cut">{whoOf(stream)}</span>
      </span>
      <span className="stream-how">
        <b>{stream.quality}</b>
        <span>
          {stream.paused
            ? 'Paused'
            : stream.method && (stream.method === 'transcoding' ? 'Transcoding' : 'Direct play')}
        </span>
      </span>
      <Place stream={stream} />
    </div>
  );
}
