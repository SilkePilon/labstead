import { isIP } from 'node:net';
import type { Finds, Item } from '@labstead/sdk';
import { silentPorts } from '../checks/target.ts';
import { findSpots, type Scene, type Spot } from '../discovery/apps/places.ts';
import type { App, Part } from '../discovery/apps/rules.ts';
import { isInner, parsePlace } from '../items/address.ts';
import type { Spotted } from './find.ts';
import { portOf } from './get.ts';

const MOST = 12;
const usual = new Set([80, 443]);

export interface Place extends Spotted {
  proxied: boolean;
  tunnel: boolean;
}
export interface Places {
  list: Place[];
  own(url: URL): boolean;
}
type Route = Item & { host?: string; path?: string; encrypted?: boolean };
type Site = Item & { hosts?: string[] };

const bare = (host: string) => host.replace(/^\[|\]$/g, '').toLowerCase();
const write = (host: string, port: number, secure: boolean, path = '/') => {
  const place = isIP(host) === 6 ? `[${host}]` : host;
  return `${secure ? 'https' : 'http'}://${place}:${port}${path}`;
};

const imageBase = (image: string | undefined) => image?.replace(/@.*$/, '').replace(/:[^/:]*$/, '');
export const mainPart = (app: App, parts: Part[]): Part | undefined =>
  parts.find(({ image }) => image && imageBase(image) === imageBase(app.image)) ?? parts[0];

const web = [new Set([80, 443]), new Set([8080, 3000, 8000, 8443, 5000, 4173, 5173])];
const fitness = ({ host, port }: Spot) => {
  if (/(^|[-.])(metrics|exporter|redis|postgres(ql)?|db)([-.]|$)/.test(host)) return web.length + 1;
  const at = web.findIndex((ports) => ports.has(port));
  return at < 0 ? web.length : at;
};
const order: Spot['way'][] = ['port', 'network', 'cluster', 'tunnel'];
function insideSpots(app: App, parts: Part[], scene: Scene): Spot[] {
  const part = mainPart(app, parts);
  const named = (app.addresses ?? []).flatMap((text) => parsePlace(text)?.port ?? []);
  const open = (part?.ports ?? []).filter(({ protocol }) => protocol !== 'udp').map(({ inside }) => inside);
  const ports = [...new Set([...open, ...named])].filter((port) => !silentPorts.has(port));
  const find: Finds = { ports };
  return findSpots({ find, app, ...(part ? { part } : {}) }, { ...scene, routes: [] })
    .filter(({ port }) => !silentPorts.has(port))
    .sort((a, b) => order.indexOf(a.way) - order.indexOf(b.way) || fitness(a) - fitness(b));
}

export function placesOf(item: App | Site, parts: Part[], scene: Scene): Places {
  const list = new Map<string, Place>();
  const names = new Set<string>();
  const exact = new Set<string>();
  const add = (address: string, proxied: boolean, { folder = '/', tunnel = false } = {}) => {
    if (!URL.canParse(address)) return;
    const url = new URL(address);
    exact.add(`${bare(url.hostname)}:${portOf(url)}`);
    if (!list.has(url.href)) list.set(url.href, { url, folder: new URL(folder, url), proxied, tunnel });
  };
  const addName = (text: string, secure: boolean | undefined, path = '/') => {
    const place = parsePlace(text);
    if (!place || place.host.includes('*') || isInner(place.host)) return;
    if (path === '/' && !isIP(place.host)) names.add(place.host);
    for (const safe of secure === undefined ? [true, false] : [secure])
      add(write(place.host, place.port ?? (safe ? 443 : 80), safe, path), true, { folder: path });
  };

  const routes = scene.routes.filter(({ app }) => app === item.id) as Route[];
  const folderOf = ({ path = '/' }: Route) => `/${path}/`.replace(/[*^$].*$/, '').replace(/\/+/g, '/');
  for (const route of routes.toSorted((a, b) => folderOf(a).length - folderOf(b).length))
    if (route.host) addName(route.host, route.encrypted, folderOf(route));
  for (const host of item.hosts ?? []) if (!names.has(parsePlace(host)?.host ?? '')) addName(host, undefined);

  if (item.link && /^https?:\/\//i.test(item.link) && URL.canParse(item.link)) {
    const url = new URL(item.link);
    const host = bare(url.hostname);
    const isName = !isIP(host);
    add(item.link, isName && usual.has(portOf(url)));
    if (isName && usual.has(portOf(url))) for (const port of usual) exact.add(`${host}:${port}`);
  }
  if (item.kind === 'app')
    for (const { way, host, port, secure } of insideSpots(item as App, parts, scene))
      for (const safe of secure === null ? [false, true] : [secure, !secure])
        add(write(host, port, safe), false, { tunnel: way === 'tunnel' });

  return {
    list: [...list.values()].slice(0, MOST),
    own: (url) => names.has(bare(url.hostname)) || exact.has(`${bare(url.hostname)}:${portOf(url)}`),
  };
}
