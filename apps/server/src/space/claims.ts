import type { SpaceType } from '@labstead/protocol';
import type { app, folder, Item, part, pool, unused, volume } from '@labstead/sdk';
import type { Core } from '../core.ts';
import { isWithin, nameOf, partsOf } from './paths.ts';
import { type Branch, find } from './tree.ts';
import { engines, typeOfName } from './types.ts';

export const OWN = 'space';
export type Folder = Item<typeof folder>;
export type Waste = Item<typeof unused>;
type Part = Item<typeof part>;
type Volume = Item<typeof volume>;
export interface Claim {
  path: string;
  type: SpaceType;
  name?: string;
  logo?: string;
  app?: string;
  item?: Folder;
}
export interface Facts {
  folders: Folder[];
  waste: Waste[];
  parts: Part[];
  volumes: Volume[];
  apps: Map<string, Item<typeof app>>;
  pools: Map<string, Item<typeof pool>>;
}

const own = (item: Pick<Item, 'from'>) => item.from.some((source) => source.plugin === OWN);
export const factsOf = (core: Core): Facts => ({
  folders: core.items.all<typeof folder>('folder').filter((item) => !own(item)),
  waste: core.items.all<typeof unused>('unused').filter((item) => !own(item)),
  parts: core.items.all<typeof part>('part'),
  volumes: core.items.all<typeof volume>('volume'),
  apps: new Map(core.items.all<typeof app>('app').map((item) => [item.id, item])),
  pools: new Map(core.items.all<typeof pool>('pool').map((item) => [item.id, item])),
});

export const machinesOf = (item: Folder, { volumes, pools, apps, parts }: Facts): string[] => {
  if (item.machine) return [item.machine];
  const on = volumes.find(({ id }) => id === item.volume);
  const below = on?.machine ?? pools.get(on?.pool ?? '')?.machine;
  if (below) return [below];
  const maker = apps.get(item.app ?? '');
  const own = parts.filter((one) => item.app !== undefined && one.app === item.app).flatMap((one) => one.machine ?? []);
  return [...new Set([...(maker?.machine ? [maker.machine] : []), ...(maker?.machines ?? []), ...own])];
};

const clean = (path: string) => path.replace(/\/+$/, '') || '/';
interface Place {
  app?: string;
  inside: string;
  outside: string;
}
const placesOn = ({ parts, volumes }: Facts, machine: string): Place[] => {
  const byId = new Map(volumes.map((one) => [one.id, one]));
  return parts
    .filter((one) => !one.machine || one.machine === machine)
    .flatMap((one) =>
      (one.mounts ?? []).flatMap(({ inside, outside, volume: id }) => {
        const path = outside ?? (id ? byId.get(id)?.path : undefined);
        return path?.startsWith('/') ? [{ app: one.app, inside: clean(inside), outside: clean(path) }] : [];
      }),
    );
};

const suffixOf = (tree: Branch, path: string): string | undefined => {
  const wanted = partsOf(path);
  const last = wanted.at(-1);
  if (!last) return undefined;
  let best: { path: string; match: number; only: boolean } | undefined;
  const visit = (at: Branch, trail: string[]) => {
    for (const kid of at.kids.values()) {
      const here = [...trail, kid.name];
      if (kid.name === last && !kid.leaf) {
        let match = 0;
        while (match < wanted.length && here.at(-1 - match) === wanted.at(-1 - match)) match++;
        if (!best || match > best.match) best = { path: `/${here.join('/')}`, match, only: true };
        else if (match === best.match) best.only = false;
      }
      visit(kid, here);
    }
  };
  visit(tree, []);
  return best?.only && (best.match > 1 || wanted.length === 1 || typeOfName(last)) ? best.path : undefined;
};

export const locate = (tree: Branch, item: Folder, places: Place[]): string | undefined => {
  if (!item.path?.startsWith('/')) return undefined;
  const path = clean(item.path);
  const mine = places
    .filter((place) => place.app !== undefined && place.app === item.app && isWithin(path, place.inside))
    .sort((a, b) => b.inside.length - a.inside.length)[0];
  if (mine) {
    const outside = clean(
      `${mine.outside === '/' ? '' : mine.outside}${mine.inside === '/' ? path : path.slice(mine.inside.length)}`,
    );
    return find(tree, outside) ? outside : undefined;
  }
  return find(tree, path) ? path : suffixOf(tree, path);
};

const guesses = (tree: Branch, taken: Claim[]): Claim[] => {
  const out: Claim[] = [];
  const visit = (at: Branch, path: string, depth: number) => {
    for (const kid of at.kids.values()) {
      const here = `${path}/${kid.name}`;
      if (kid.leaf || taken.some((claim) => isWithin(here, claim.path))) continue;
      const type = typeOfName(kid.name);
      const covered = type && taken.some((claim) => claim.type === type && isWithin(claim.path, here));
      if (type && !covered) {
        out.push({ path: here, type });
        if (type !== 'downloads') continue;
      } else if (depth < 5) visit(kid, here, depth + 1);
    }
  };
  visit(tree, '', 1);
  return out;
};

export const claimsOf = (tree: Branch, machine: string, facts: Facts): Claim[] => {
  const places = placesOn(facts, machine);
  const onMachine = (item: Folder) => {
    const at = machinesOf(item, facts);
    return !at.length || at.includes(machine);
  };
  const claims = new Map<string, Claim>();
  for (const item of facts.folders) {
    const path = onMachine(item) ? locate(tree, item, places) : undefined;
    if (!path || path === '/' || claims.has(path)) continue;
    const maker = item.app ? facts.apps.get(item.app) : undefined;
    claims.set(path, { path, type: item.type, name: item.name, logo: item.logo ?? maker?.logo, app: item.app, item });
  }
  for (const path of engines) if (find(tree, path) && !claims.has(path)) claims.set(path, { path, type: 'containers' });
  const typed = [...claims.values()];

  const users = new Map<string, Set<string>>();
  const use = (path: string, id: string | undefined) => {
    if (!id || path === '/' || !find(tree, path) || partsOf(path).length < 2) return;
    users.set(path, (users.get(path) ?? new Set()).add(id));
  };
  for (const place of places) use(place.outside, place.app);
  for (const one of facts.volumes) {
    if (!one.path?.startsWith('/') || (one.machine && one.machine !== machine)) continue;
    for (const id of one.apps?.length ? one.apps : [one.app]) use(clean(one.path), id);
  }
  for (const [path, apps] of users) {
    const [id] = apps;
    if (apps.size !== 1 || claims.has(path)) continue;
    if (
      typed.some((claim) => isWithin(claim.path, path) || (claim.type !== 'containers' && isWithin(path, claim.path)))
    )
      continue;
    if (typeOfName(nameOf(path))) continue;
    const maker = facts.apps.get(id!);
    claims.set(path, { path, type: 'apps', name: maker?.name ?? nameOf(path), logo: maker?.logo, app: id });
  }
  const all = [...claims.values()];
  return [...all, ...guesses(tree, all)];
};
