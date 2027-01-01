import { makerLogo, systemLogo } from '@labstead/protocol/marks';
import { Talk } from '../dither/busy';
import type { ItemOf } from '../live/kinds';
import { Icon, type IconName } from './icon';
import { Badge } from './logo';

export type Device = ItemOf<'device'>;
const icons: Record<NonNullable<Device['type']>, IconName> = {
  laptop: 'laptop',
  desktop: 'screen',
  phone: 'phone',
  tablet: 'tablet',
  tv: 'tv',
  server: 'server',
  nas: 'drive',
  router: 'router',
  switch: 'network',
  accessPoint: 'router',
  camera: 'video',
  smart: 'bulb',
  other: 'screen',
};
const TALKS = 125_000;
export const talkOf = ({ download = 0, upload = 0 }: Device) => download + upload;
export const lookOf = (device: Device) => (device.state !== 'online' ? 'off' : talkOf(device) > TALKS ? 'busy' : 'on');
const seedOf = (id: string) => [...id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % 17;

export const DeviceFace = ({ device, size, icon }: { device: Device; size: number; icon: number }) => (
  <>
    {lookOf(device) === 'busy' && <Talk seed={seedOf(device.id)} />}
    <Icon name={device.type ? icons[device.type] : 'screen'} size={icon} />
    <Badge name={device.logo ?? makerLogo(device) ?? systemLogo(device)} size={size} />
  </>
);
export const DeviceMark = ({ device, size = 40, from }: { device: Device; size?: number; from?: string }) => (
  <span className={`app-card ${lookOf(device)}`} data-from={from} style={{ width: size }}>
    <DeviceFace device={device} size={size} icon={Math.round(size * 0.48)} />
  </span>
);
