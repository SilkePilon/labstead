import type { Draft, device } from '@labstead/sdk';
import { type DeviceType, deviceType, systemName } from '../_mesh/device.ts';

type Device = Draft<typeof device>;
export interface Found {
  mac?: string;
  given?: string;
  host?: string;
  ips?: readonly (string | null | undefined)[];
  maker?: string;
  os?: string;
  type?: DeviceType;
}

const makers: [pattern: RegExp, type: DeviceType][] = [
  [/hikvision|dahua|reolink|axis comm|amcrest|ezviz|wyze/, 'camera'],
  [/synology|qnap|asustor|terramaster/, 'nas'],
  [/raspberry|super ?micro|proxmox/, 'server'],
  [
    /espressif|tuya|shelly|allterco|signify|philips light|ikea|sonoff|itead|nest labs|ecobee|tado|sonos|aqara|lumi/,
    'smart',
  ],
  [/roku|vizio/, 'tv'],
];
const places: [pattern: RegExp, type: DeviceType][] = [
  [/(^|[^a-z])(cam|camera|doorbell|webcam)([^a-z]|$)/, 'camera'],
  [/(^|[^a-z])(shelly|tasmota|esp(32|8266|home)?|hue|plug|bulb|thermostat|sonos|homepod)/, 'smart'],
  [/(^|[^a-z])(bravia|webos|roku|firetv|android-?tv)/, 'tv'],
];
const legal =
  /[\s,.]+(inc|ltd|llc|corp|corporation|co|gmbh|ag|bv|ab|sa|limited|technologies|technology|electronics)\b.*$/i;

export const macOf = (text: string | null | undefined) => {
  const plain = String(text ?? '')
    .toLowerCase()
    .replace(/[^0-9a-f]/g, '');
  return plain.length === 12 && !/^(0+|f+)$/.test(plain) ? plain.match(/../g)!.join(':') : undefined;
};
export const makerOf = (text: string | null | undefined) => {
  const plain = String(text ?? '').trim();
  if (!plain || /^(unknown|\(unknown.*|private|n\/a|-+)$/i.test(plain)) return undefined;
  return plain.replace(/\s*\(.*$/, '').replace(legal, '') || plain;
};
const real = (text: string | null | undefined) => {
  const plain = String(text ?? '').trim();
  return plain && !/^(\*|\?|-|unknown|null|\(unknown\)|\(name not found\))$/i.test(plain) ? plain : undefined;
};
export const signalOf = (dbm: number | undefined) =>
  dbm === undefined || dbm >= 0 ? undefined : Math.round(Math.min(100, Math.max(0, 2 * (dbm + 100))));
export const numberOf = (value: unknown) => {
  const number = typeof value === 'string' && value.trim() === '' ? Number.NaN : Number(value ?? Number.NaN);
  return Number.isFinite(number) ? number : undefined;
};
export const momentOf = (seconds: unknown) => {
  const time = (numberOf(seconds) ?? 0) * 1000;
  return time > 1e11 ? time : undefined;
};
const MINUTE = 60_000;
export const startOf = (uptimeSeconds: unknown, now = Date.now()) => {
  const uptime = numberOf(uptimeSeconds);
  return uptime ? Math.round((now - uptime * 1000) / MINUTE) * MINUTE : undefined;
};

const typeOf = (name: string, maker: string | undefined, os: string | undefined): DeviceType | undefined => {
  const plain = name.toLowerCase();
  const made = (maker ?? '').toLowerCase();
  return (
    places.find(([pattern]) => pattern.test(plain))?.[1] ??
    deviceType(name) ??
    makers.find(([pattern]) => pattern.test(made))?.[1] ??
    deviceType('', os)
  );
};

export function homeDevice(found: Found): Omit<Device, 'state'> {
  const mac = macOf(found.mac);
  const ips = [
    ...new Set((found.ips ?? []).filter((ip): ip is string => Boolean(ip) && !/^(0\.0\.0\.0|::)$/.test(ip!))),
  ];
  const host = real(found.host);
  const maker = makerOf(found.maker);
  const name = real(found.given) ?? host?.split('.')[0] ?? ips[0] ?? mac ?? 'Device';
  return {
    id: mac ?? ips[0] ?? name,
    name,
    type: found.type ?? typeOf(`${name} ${host ?? ''}`, maker, found.os),
    os: systemName(found.os),
    maker,
    macs: mac ? [mac] : undefined,
    hostnames: host ? [host] : undefined,
    ips: ips.length ? ips : undefined,
  };
}
