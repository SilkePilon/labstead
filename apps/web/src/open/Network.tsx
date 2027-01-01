import { useEffect, useState } from 'react';
import { LiveGraph } from '../dither/charts';
import { useFormat } from '../format';
import { useLiveField } from '../live/feed';
import { keepPlace, pushView, type View } from '../state/ui';
import { type Device, DeviceMark } from '../ui/device';
import { Icon } from '../ui/icon';
import { Logo } from '../ui/logo';
import { Tabs } from '../ui/tabs';
import { isPrivate, useDevices } from '../widgets/network/devices';
import { speedText } from '../widgets/short';
import { useSources } from '../widgets/source';
import { useMany } from './many';
import { Frame } from './Sheet';

const GRAPHS = 30;
const FLOOR = 60_000;
function Graph({ device }: { device: Device }) {
  const { feed } = useLiveField('device', device.id, 'download', device.download, FLOOR);
  return <LiveGraph feed={feed} className="net-graph" slot={8} />;
}
export const wayOf = ({ connection, network }: Device) =>
  connection === 'relayed'
    ? 'Relayed'
    : connection === 'direct'
      ? 'Direct'
      : network === 'wifi'
        ? 'Wi-Fi'
        : network === 'cable'
          ? 'Cable'
          : undefined;
const aboutOf = ({ name, os, owner, maker, ips }: Device) =>
  [os, owner].filter(Boolean).join(', ') || maker || ips?.find((ip) => ip !== name);
function Line({ device, graph }: { device: Device; graph: boolean }) {
  const format = useFormat();
  const on = device.state === 'online';
  const way = [
    wayOf(device),
    device.latency !== undefined
      ? `${Math.round(device.latency)} ms`
      : device.signal !== undefined && `${Math.round(device.signal)}% signal`,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <li>
      <button type="button" onClick={() => pushView({ name: 'device', id: device.id })}>
        <DeviceMark device={device} />
        <span className="text">
          <b className="cut">{device.name}</b>
          <span className="cut">{aboutOf(device)}</span>
        </span>
        <span className="net-way tab">
          {on
            ? way || 'Online'
            : device.state === 'blocked'
              ? 'Blocked'
              : device.lastSeenAt === undefined
                ? 'Offline'
                : `Offline since ${format.since(device.lastSeenAt)}`}
        </span>
        {on && graph && device.download !== undefined ? <Graph device={device} /> : <span />}
        <span className="net-rate tab">
          {on && device.download !== undefined ? speedText(format, device.download) : ''}
        </span>
      </button>
    </li>
  );
}
const networks = [
  { value: 'private', label: 'Private network' },
  { value: 'home', label: 'Home network' },
];
export default function Network({ tab }: View) {
  const { list, state } = useDevices();
  const away = list.filter(isPrivate);
  const both = away.length > 0 && away.length < list.length;
  const [picked, setPicked] = useState(tab ?? 'private');
  const now = both ? picked : away.length ? 'private' : 'home';
  const shown = both ? list.filter((device) => isPrivate(device) === (now === 'private')) : list;
  const sources = useSources(shown);
  const many = useMany(
    shown,
    'devices',
    ({ name, owner = '', os = '', ips = [] }) => `${name} ${owner} ${os} ${ips.join(' ')}`,
  );
  const { only } = sources;
  useEffect(() => keepPlace({ tab: now }), [now]);
  return (
    <Frame
      loading={state === 'loading'}
      lead={only?.logo ? <Logo name={only.logo} label={only.name} size={20} /> : <Icon name="network" size={18} />}
      title={now === 'private' ? 'Private network' : 'Home network'}
      note={
        shown.length
          ? `${shown.filter((device) => device.state === 'online').length} of ${shown.length} devices online`
          : undefined
      }
      bar={
        (both || many.bar) && (
          <>
            {both && <Tabs label="Network" options={networks} value={now} onValueChange={setPicked} />}
            {many.bar}
          </>
        )
      }
    >
      <ul className="net">
        {many.list.map((device, i) => (
          <Line key={device.id} device={device} graph={i < GRAPHS} />
        ))}
      </ul>
      {!list.length && state !== 'loading' && <p className="none">No devices found</p>}
      {many.end}
    </Frame>
  );
}
