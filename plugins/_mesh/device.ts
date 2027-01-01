import type { Draft, device, issue } from '@labstead/sdk';

export type DeviceType = NonNullable<Draft<typeof device>['type']>;

const EVERYWHERE = new Set(['0.0.0.0/0', '::/0']);
const systems: Record<string, string> = {
  linux: 'Linux',
  windows: 'Windows',
  macos: 'macOS',
  darwin: 'macOS',
  ios: 'iOS',
  ipados: 'iPadOS',
  tvos: 'tvOS',
  android: 'Android',
  freebsd: 'FreeBSD',
  openbsd: 'OpenBSD',
};
const types: Record<string, DeviceType> = {
  macos: 'laptop',
  darwin: 'laptop',
  windows: 'desktop',
  ios: 'phone',
  ipados: 'tablet',
  android: 'phone',
  tvos: 'tv',
  linux: 'server',
  freebsd: 'server',
  openbsd: 'server',
};
const names: [pattern: RegExp, type: DeviceType][] = [
  [/(^|[^a-z])(iphone|phone|pixel|galaxy-s|oneplus)/, 'phone'],
  [/(^|[^a-z])(ipad|tablet|galaxy-tab)/, 'tablet'],
  [/macbook|laptop|notebook|thinkpad|(^|[^a-z])xps/, 'laptop'],
  [/(^|[^a-z])(imac|desktop|workstation|pc)([^a-z]|$)/, 'desktop'],
  [/(^|[^a-z])(nas|synology|diskstation|truenas|unraid)([^a-z]|$)/, 'nas'],
  [/(^|[^a-z])(router|openwrt|opnsense|pfsense|gateway)([^a-z]|$)/, 'router'],
  [/apple-?tv|(^|[^a-z])(tv|shield|chromecast)([^a-z]|$)/, 'tv'],
  [/(^|[^a-z])(server|vps|node|pi|raspberrypi)([^a-z]|$)/, 'server'],
];

const keyOf = (os: string | undefined) => (os ?? '').trim().toLowerCase();
export const systemName = (os: string | undefined) => systems[keyOf(os)] ?? (os?.trim() || undefined);
export function deviceType(name: string, os?: string): DeviceType | undefined {
  const plain = name.toLowerCase();
  return names.find(([pattern]) => pattern.test(plain))?.[1] ?? types[keyOf(os)];
}

export const momentOf = (text: string | null | undefined) => {
  const time = text ? Date.parse(text) : Number.NaN;
  return time > 1e11 ? time : undefined;
};
export const futureOf = (time: number | undefined) => (time !== undefined && time > Date.now() ? time : undefined);
export const filled = <T>(list: readonly T[] | null | undefined): T[] | undefined =>
  list?.length ? [...list] : undefined;

export const isExit = (route: string) => EVERYWHERE.has(route);
export const splitRoutes = (routes: readonly string[] = []) => ({
  exitNode: routes.some(isExit) || undefined,
  routes: filled(routes.filter((route) => !isExit(route))),
});

const noticed = new Map<string, number>();
export function waitingRoutes(
  device: { id: string; name: string; link?: string },
  offered: readonly string[] = [],
  allowed: readonly string[] = [],
): Draft<typeof issue>[] {
  const waiting = offered.filter((route) => !allowed.includes(route));
  if (!waiting.length) {
    noticed.delete(device.id);
    return [];
  }
  const since = noticed.get(device.id) ?? Date.now();
  noticed.set(device.id, since);
  const named = [...waiting.filter((route) => !isExit(route)), ...(waiting.some(isExit) ? ['exit node'] : [])];
  return [
    {
      id: `routes:${device.id}`,
      name: `Routes of ${device.name} are not allowed yet`,
      why: named.join(', '),
      level: 'look',
      since,
      link: device.link,
      cannot: ['mute', 'unmute', 'resolve'],
    },
  ];
}
