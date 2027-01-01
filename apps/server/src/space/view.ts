import { createHash } from 'node:crypto';
import type { Me, SpaceNode, SpaceType } from '@labstead/protocol';
import type { Claim, Facts, Folder, Waste } from './claims.ts';
import { claimsOf, machinesOf } from './claims.ts';
import { junkNames, junkTypes } from './junk.ts';
import { nameOf, partsOf, plainName } from './paths.ts';
import type { RootPlan } from './roots.ts';
import type { JunkGroups } from './store.ts';
import { type Branch, find, lineTo, shrink } from './tree.ts';
import { engineParts, isPassage, looks } from './types.ts';

export interface Tile {
  id: string;
  name: string;
  bytes: number;
  type?: SpaceType;
  used?: number;
  changed?: number;
  count?: number;
  logo?: string;
  icon?: string;
  app?: string;
  note?: string;
  unused?: boolean;
  live?: boolean;
  item?: Folder;
  kids?: Tile[];
}
export interface View {
  tiles: Tile[];
  total: number;
  byId: Map<string, Tile>;
}

const MOST_KIDS = 80;
const SMALLEST = 1 / 5000;
const idOf = (text: string) => createHash('sha1').update(text).digest('base64url').slice(0, 14);
const sumOf = (tiles: Tile[]) => tiles.reduce((sum, tile) => sum + tile.bytes, 0);
const bigFirst = (a: Tile, b: Tile) => b.bytes - a.bytes;

const copyOf = (at: Branch): Branch => ({
  ...at,
  kids: new Map([...at.kids].map(([name, kid]) => [name, copyOf(kid)])),
});
const carve = (tree: Branch, path: string): Branch | undefined => {
  const at = find(tree, path);
  if (!at) return undefined;
  const line = lineTo(tree, path);
  for (const one of line.slice(0, -1)) {
    one.bytes = Math.max(0, one.bytes - at.bytes);
    one.files = Math.max(0, one.files - at.files);
  }
  const above = line.at(-2);
  if (above) {
    above.kids.delete(at.name);
    above.entries = Math.max(0, above.entries - 1);
  }
  return at;
};

const tileOf = (at: Branch, path: string): Tile => ({
  id: idOf(path),
  name: at.name,
  bytes: at.bytes,
  changed: at.changed || undefined,
  count: at.leaf ? undefined : at.files,
  kids: at.leaf ? undefined : [...at.kids.values()].map((kid) => tileOf(kid, `${path}/${kid.name}`)),
});

const withRows = (tiles: Tile[], item: Folder | undefined, path: string): Tile[] => {
  const rows = item?.largest ?? [];
  if (!rows.length) return tiles;
  const byName = new Map(rows.filter((row) => row.items === undefined).map((row) => [plainName(row.name), row]));
  let met = 0;
  const named = tiles.map((tile) => {
    const row = byName.get(plainName(tile.name));
    if (!row) return tile;
    met++;
    return {
      ...tile,
      name: row.name,
      used: row.usedAt,
      live: row.inUse || undefined,
      unused: row.unused !== undefined || undefined,
    };
  });
  const fits = met * 3 >= Math.min(byName.size, tiles.length);
  if (tiles.length && fits) return named;
  return rows.map((row) => ({
    id: idOf(`${path}\0${row.name}`),
    name: row.name,
    bytes: row.size,
    used: row.usedAt,
    count: row.items,
    live: row.inUse || undefined,
    unused: row.unused !== undefined || undefined,
  }));
};

const enginesOf = (tile: Tile, waste: Waste[]): Tile[] => {
  const groups = new Map<string, Tile>();
  for (const kid of tile.kids ?? []) {
    const name = engineParts[kid.name] ?? 'Other';
    const group = groups.get(name) ?? { id: idOf(`${tile.id}\0${name}`), name, bytes: 0, kids: [] };
    group.bytes += kid.bytes;
    group.kids!.push(...(name === 'Volumes' ? (kid.kids ?? []) : []));
    groups.set(name, group);
  }
  const from: Record<string, string> = { images: 'Images and containers', volumes: 'Volumes', cache: 'Build cache' };
  for (const item of waste) {
    const group = groups.get(from[item.type] ?? '');
    if (!group) continue;
    const bytes = Math.min(item.size, group.bytes);
    group.bytes -= bytes;
    groups.set(item.id, { id: idOf(`unused\0${item.id}`), name: item.name, bytes, count: item.items, unused: true });
  }
  return [...groups.values()].filter((group) => group.bytes > 0);
};

const loose = (tree: Branch, used: number): Tile[] => {
  const large = Math.max(1e9, used * 0.02);
  const least = Math.max(1e5, used / 10_000);
  const own: Tile[] = [];
  const rest: Tile[] = [];
  const visit = (at: Branch, path: string) => {
    let left = at.bytes;
    for (const kid of [...at.kids.values()].sort((a, b) => b.bytes - a.bytes)) {
      if (kid.bytes < least) continue;
      const here = `${path}/${kid.name}`;
      left -= kid.bytes;
      const only = at.kids.size === 1 && kid.bytes > at.bytes * 0.95;
      if (!kid.leaf && (isPassage(kid.name) || (only && partsOf(here).length < 4)) && kid.bytes >= large)
        visit(kid, here);
      else (kid.bytes >= large && !kid.leaf ? own : rest).push({ ...tileOf(kid, here), type: 'folder' });
    }
    if (left > least * 10)
      rest.push({ id: idOf(`${path}\0rest`), name: path ? nameOf(path) : 'Small files', bytes: left, count: at.files });
  };
  const home = carve(tree, '/home') ?? carve(tree, '/Users');
  visit(tree, '');
  const tiles: Tile[] = own.map((tile) => ({ ...tile, icon: looks.folder.icon }));
  if (home && home.bytes > 1e6)
    tiles.push({ ...tileOf(home, `/${home.name}`), name: 'Home folders', type: 'files', icon: looks.files.icon });
  if (rest.length) tiles.push({ id: idOf('other'), name: 'Other', type: 'other', bytes: sumOf(rest), kids: rest });
  return tiles;
};

const unwrap = (kids: Tile[], type: SpaceType): Tile[] => {
  const only = kids.length === 1 ? kids[0]! : undefined;
  const passes = only?.kids?.length && (type === 'downloads' || isPassage(only.name));
  return passes ? unwrap(only.kids!, type) : kids;
};
const perApp = (tiles: Tile[]): Tile[] =>
  [...Map.groupBy(tiles, (tile) => tile.app ?? tile.id).values()].map((same) =>
    same.length === 1
      ? same[0]!
      : {
          ...same[0]!,
          id: idOf(`app\0${same[0]!.app}`),
          bytes: sumOf(same),
          count: same.reduce((sum, tile) => sum + (tile.count ?? 0), 0),
          changed: Math.max(0, ...same.map((tile) => tile.changed ?? 0)) || undefined,
          kids: same.flatMap((tile) => tile.kids ?? []),
        },
  );
const group = (type: SpaceType, parts: Tile[], first: Claim): Tile => {
  const look = looks[type];
  const single = parts.length === 1;
  return {
    id: idOf(`group\0${type}`),
    name: look.name,
    type,
    icon: look.icon,
    logo: type === 'apps' ? undefined : parts.find((part) => part.logo)?.logo,
    app: single ? first.app : undefined,
    item: single && type !== 'apps' ? first.item : undefined,
    bytes: sumOf(parts),
    count: parts.reduce((sum, part) => sum + (part.count ?? 0), 0) || undefined,
    changed: Math.max(0, ...parts.map((part) => part.changed ?? 0)) || undefined,
    kids:
      type === 'apps'
        ? perApp(parts)
        : !single && type === 'files'
          ? parts
          : parts.flatMap((part) => unwrap(part.kids ?? [], type)),
  };
};

export const buildView = (plan: RootPlan, whole: Branch, junk: JunkGroups, facts: Facts): View => {
  const tree = copyOf(whole);
  const claims = claimsOf(tree, plan.machine, facts);
  const wasted: [type: SpaceType, tile: Tile][] = [];
  for (const type of junkTypes) {
    const files = junk[type];
    if (!files?.length) continue;
    for (const file of files) shrink(tree, file.path, file.bytes, file.way === 'file' ? 1 : 0);
    const into: SpaceType = type === 'logs' ? 'logs' : type === 'downloads' ? 'downloads' : 'other';
    const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
    const { name, reason } = junkNames[type];
    wasted.push([into, { id: idOf(`junk\0${type}`), name, note: reason, bytes, count: files.length, unused: true }]);
  }
  const groups = new Map<SpaceType, { claim: Claim; tiles: Tile[] }>();
  const into = (type: SpaceType, claim: Claim, tile: Tile) => {
    const now = groups.get(type);
    if (now) now.tiles.push(tile);
    else groups.set(type, { claim, tiles: [tile] });
  };
  for (const claim of [...claims].sort((a, b) => b.path.length - a.path.length)) {
    const at = carve(tree, claim.path);
    if (!at || at.bytes <= 0) continue;
    const tile = tileOf(at, claim.path);
    const waste = facts.waste.filter((item) => !item.machine || item.machine === plan.machine);
    const kids =
      claim.type === 'containers' ? enginesOf(tile, waste) : withRows(tile.kids ?? [], claim.item, claim.path);
    const count = claim.item?.items ?? (claim.type === 'series' || claim.type === 'movies' ? at.entries : tile.count);
    into(claim.type, claim, {
      ...tile,
      kids,
      count,
      name: claim.name ?? tile.name,
      logo: claim.logo,
      app: claim.app,
      item: claim.item,
    });
  }
  const tiles = [...groups].map(([type, { claim, tiles: parts }]) => group(type, parts, claim));
  const place = (type: SpaceType, tile: Tile) => {
    let at = tiles.find((one) => one.type === type);
    if (!at) tiles.push((at = { id: idOf(`group\0${type}`), ...looks[type], type, bytes: 0, kids: [] }));
    at.bytes += tile.bytes;
    at.kids = [...(at.kids ?? []), tile];
  };
  for (const tile of loose(tree, whole.bytes)) {
    if (tile.type === 'other') for (const kid of tile.kids ?? []) place('other', kid);
    else tiles.push(tile);
  }
  for (const [type, tile] of wasted) place(type, tile);
  const system = plan.used - whole.bytes;
  if (system > Math.max(1e8, plan.used / 200)) {
    const name = plan.mounts.some((mount) => mount.path === '/') ? 'System' : 'Not measured';
    place('other', { id: idOf('system'), name, bytes: system });
  }
  for (const tile of tiles) tile.icon ??= looks[tile.type ?? 'folder'].icon;
  return finish(tiles.filter((tile) => tile.bytes > 0));
};

export const sketchView = (machine: string, used: number, facts: Facts): View => {
  const tiles: Tile[] = [];
  for (const item of facts.folders) {
    if (!machinesOf(item, facts).includes(machine)) continue;
    const logo = item.logo ?? (item.app ? facts.apps.get(item.app)?.logo : undefined);
    tiles.push({
      id: idOf(`item\0${item.id}`),
      name: item.name,
      type: item.type,
      icon: looks[item.type].icon,
      logo,
      app: item.app,
      item,
      bytes: item.size,
      count: item.items,
      kids: withRows([], item, item.id),
    });
  }
  const data = facts.volumes
    .filter((one) => one.machine === machine && one.used && one.type !== 'share' && one.type !== 'folder')
    .map((one): Tile => {
      const app = one.app ?? one.apps?.[0];
      const maker = app ? facts.apps.get(app) : undefined;
      return { id: idOf(`volume\0${one.id}`), name: maker?.name ?? one.name, logo: maker?.logo, app, bytes: one.used! };
    });
  if (data.length) tiles.push({ id: idOf('group\0apps'), ...looks.apps, type: 'apps', bytes: sumOf(data), kids: data });
  const rest = used - sumOf(tiles);
  if (rest > used / 200)
    tiles.push({ id: idOf('system'), name: 'Not measured yet', type: 'other', icon: 'drive', bytes: rest });
  return finish(tiles);
};

const finish = (tiles: Tile[]): View => {
  const byId = new Map<string, Tile>();
  const learn = (tile: Tile) => {
    byId.set(tile.id, tile);
    tile.kids?.sort(bigFirst);
    for (const kid of tile.kids ?? []) learn(kid);
  };
  for (const tile of tiles.sort(bigFirst)) learn(tile);
  return { tiles, total: sumOf(tiles), byId };
};

export interface Sight {
  me: Me;
  names: boolean;
  app(id: string): boolean;
  item(item: Folder): boolean;
}
const mayOpen = (tile: Tile, sight: Sight) =>
  tile.item ? sight.item(tile.item) : tile.app ? sight.names && sight.app(tile.app) : sight.names;

export const show = (
  tile: Tile,
  depth: number,
  sight: Sight,
  before?: View,
  open = mayOpen(tile, sight),
): SpaceNode => {
  const { item: _item, kids, used, ...plain } = tile;
  const old = before?.byId.get(tile.id);
  const hidden = tile.app !== undefined && !sight.app(tile.app);
  const node: SpaceNode = {
    ...plain,
    ...(hidden ? { app: undefined, logo: undefined } : {}),
    bytes: Math.round(tile.bytes),
    used: used ?? null,
    added: before ? Math.round(tile.bytes - (old?.bytes ?? 0)) : undefined,
  };
  if (!kids?.length || depth <= 0 || !open) return node;
  const visible = kids.filter((kid) => !kid.app || sight.app(kid.app));
  const shown = visible.filter((kid, at) => at < MOST_KIDS && (kid.bytes >= tile.bytes * SMALLEST || kid.unused));
  const rest = tile.bytes - sumOf(shown);
  node.kids = shown.map((kid) => show(kid, depth - 1, sight, before, open || mayOpen(kid, sight)));
  if (rest > tile.bytes * 0.002) {
    const counted = tile.count !== undefined && kids.length ? Math.max(0, tile.count - shown.length) : 0;
    const count = tile.type === 'series' || tile.type === 'movies' ? counted : kids.length - shown.length;
    node.kids.push({
      id: `${tile.id}~`,
      name: count ? 'Smaller items' : 'Small files',
      bytes: Math.round(rest),
      used: null,
      count: count || undefined,
      more: true,
    });
  }
  return node;
};
