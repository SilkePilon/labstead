import { useState } from 'react';
import { Weave } from '../../dither/charts';
import { DAY, useFormat } from '../../format';
import { serverNow } from '../../live/time';
import { spanOf } from '../../state/boards';
import { openView } from '../../state/ui';
import { type Device, DeviceFace, lookOf } from '../../ui/device';
import { Name } from '../../ui/name';
import type { FaceProps } from '../kit';
import { Big, Empty, Under } from '../parts';
import { fitOf } from '../short';
import { SourceFace, useSources } from '../source';
import { useDevices } from './devices';

const level = { busy: 4, on: 2, off: 0 } as const;
const WIDEST = 14;
const words: Record<Device['state'], string> = { online: 'Online', offline: 'Offline', blocked: 'Blocked' };
export default function Devices({ id, size, kind }: FaceProps) {
  const format = useFormat();
  const inside = kind === 'tailnet';
  const { list, online, state } = useDevices(inside ? 'private' : 'home');
  const sources = useSources(list);
  const [over, setOver] = useState<string | null>(null);
  const shown = list.find((device) => device.id === over);
  const [w, h] = spanOf(size);
  const head = {
    icon: inside ? 'network' : 'router',
    title: inside ? 'Private network' : 'Home network',
    only: sources.only,
  } as const;
  if (!list.length) return <SourceFace {...head}>{state !== 'loading' && <Empty>No devices found</Empty>}</SourceFace>;
  if (w === 1) {
    const off = list.filter((device) => device.state !== 'online');
    const fresh = inside ? [] : list.filter(({ addedAt = 0 }) => serverNow() - addedAt < DAY);
    const wide = Math.min(WIDEST, Math.ceil(list.length / 2));
    return (
      <SourceFace {...head}>
        <Big value={online} unit="online" size={fitOf(online, 'online')} />
        <Under>
          {fresh[0]
            ? fresh.length === 1
              ? `New: ${fresh[0].name}`
              : `${fresh.length} new today`
            : off.length
              ? `${off.length} ${off.some(({ state: now }) => now === 'blocked') ? 'not online' : 'offline'}`
              : 'All online'}
        </Under>
        <Weave
          rows={[0, 1].map((row) =>
            Array.from({ length: wide }, (_, i) => {
              const device = list[row * wide + i];
              return device ? { level: level[lookOf(device)] } : null;
            }),
          )}
          className="days short"
        />
      </SourceFace>
    );
  }
  const named = h === 2;
  const columns = named ? 3 : 5;
  const room = named ? 9 : 10;
  const some = list.slice(0, list.length > room ? room - 1 : room);
  const left = list.length - some.length;
  const note =
    shown &&
    (shown.state === 'online'
      ? shown.latency === undefined
        ? 'online'
        : `${Math.round(shown.latency)} ms`
      : words[shown.state].toLowerCase());
  return (
    <SourceFace {...head} aside={shown ? `${shown.name}, ${note}` : `${online} online`}>
      <ul
        className={`launcher devices${named ? ' named' : ''}`}
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        onPointerLeave={() => setOver(null)}
      >
        {some.map((device) => (
          <li key={device.id}>
            <button
              type="button"
              className={`app-card ${lookOf(device)}`}
              data-from={`${id}/${device.id}`}
              aria-label={`${device.name}. ${words[device.state]}`}
              onPointerEnter={() => setOver(device.id)}
              onFocus={() => setOver(device.id)}
              onBlur={() => setOver(null)}
              onClick={(event) => {
                event.stopPropagation();
                openView({ name: 'device', id: device.id }, `${id}/${device.id}`);
              }}
            >
              <DeviceFace device={device} size={named ? 48 : 40} icon={named ? 24 : 20} />
            </button>
            {named && (
              <span className="cut">
                <Name>{device.name}</Name>
              </span>
            )}
          </li>
        ))}
        {left > 0 && (
          <li>
            <button
              type="button"
              className="app-card rest"
              aria-label={`${format.plural(left, 'more device')}`}
              onClick={(event) => {
                event.stopPropagation();
                openView({ name: 'network', tab: inside ? 'private' : 'home' }, id);
              }}
            >
              +{left}
            </button>
          </li>
        )}
      </ul>
    </SourceFace>
  );
}
