import type { Item } from '@labstead/sdk';
import type { Core, Module } from '../core.ts';
import type { Scene } from '../discovery/apps/places.ts';
import type { App, Part } from '../discovery/apps/rules.ts';
import { type Around, findOwnPart, lookAround } from '../discovery/around.ts';
import { inTurn } from '../discovery/work.ts';
import { WEBSITE } from '../items/merge.ts';
import { product } from '../product.ts';
import { createBook, type Kept, type Row } from './book.ts';
import { type Icon, loadIcon, searchPage } from './find.ts';
import { createGet, type Get, type GetOptions } from './get.ts';
import { mainPart, type Places, placesOf } from './places.ts';
import { isTechnical, spellingOf } from './spelling.ts';

const SECOND = 1000;
const HOUR = 3600 * SECOND;
const DAY = 24 * HOUR;
const FRESH = 14 * DAY;
const SOON = 2 * SECOND;
const CALM = 20 * SECOND;
const STARTING = 300 * SECOND;
const SETTLES = 60 * SECOND;
const LONGEST = 25 * SECOND;
const AT_ONCE = 3;
const kinds = ['app', 'site'];
const resting = new Set(['stopped', 'down', 'starting']);

interface Target {
  id: string;
  item: Item & { version?: string; image?: string; icon?: string; state?: string };
  name: string;
  logo?: string;
  chosen: boolean;
  places: Places;
  address?: string;
  sign: string;
}
export interface IconOptions extends Partial<Pick<GetOptions, 'find' | 'wait'>> {
  now?: () => number;
  around?: Around;
  get?: Get;
  soon?: number;
  settles?: number;
}

export const createIcons = (core: Core, options: IconOptions = {}): Module => {
  const { config, logos, items } = core;
  const { now = Date.now, settles = SETTLES } = options;
  const log = core.log('icons');
  const book = createBook(core);
  const get = options.get ?? createGet({ offline: config.offline, ...options });
  const around = options.around ?? lookAround();
  const ownImage = new RegExp(`(^|/)${product.name}(:|@|$)`, 'i');
  const began = now();
  const stopper = new AbortController();
  const stops: (() => void)[] = [];
  let waiting: NodeJS.Timeout | undefined;
  let settling: NodeJS.Timeout | undefined;
  let running: Promise<void> | undefined;
  let again = false;
  const isOn = () => core.settings.get().icons;

  const readScene = () => {
    const parts = items.all('part') as Part[];
    const own = findOwnPart(around, parts, ownImage);
    const scene: Scene = {
      ...{ around, machines: items.all('machine'), routes: items.all('route') },
      ...(own ? { own } : {}),
    };
    return { scene, parts: Map.groupBy(parts, ({ app }) => app) };
  };
  const targetOf = (item: Target['item'], { scene, parts }: ReturnType<typeof readScene>): Target => {
    const bare = items.bare(item.kind, item.id) ?? { name: item.name };
    const mine = parts.get(item.id) ?? [];
    const places = placesOf(item as App, mine, scene);
    const address = [bare.logo, item.icon].find((text) => text && /^https?:\/\//i.test(text) && URL.canParse(text));
    return {
      ...{ id: `${item.kind}/${item.id}`, item, places, name: bare.name, chosen: bare.chosen === WEBSITE },
      ...(bare.logo ? { logo: bare.logo } : {}),
      ...(address ? { address } : {}),
      sign: JSON.stringify([
        item.version,
        mainPart(item as App, mine)?.image,
        address,
        places.list.map(({ url }) => url.href),
      ]),
    };
  };
  const isReal = ({ logo }: Target) => logo !== undefined && (/^(data:|\/)/.test(logo) || logos.knows(logo));

  const dress = (target: Target) => {
    const row = book.rows.get(target.id);
    if (!row) return;
    const found = row.given ?? row.page;
    items.dress(target.item.kind, target.item.id, {
      ...(row.page ? { page: row.page.logo } : {}),
      ...(found && !isReal(target) ? { logo: found.logo, over: target.logo } : {}),
      ...(row.name ? { name: row.name, from: row.from } : {}),
    });
  };
  const keep = async ({ sum, kind, bytes, source, width, height }: Icon, proxied: boolean): Promise<Kept> => {
    const logo = `site-${sum.slice(0, 16)}`;
    await logos.keep(logo, kind, bytes);
    return { logo, source, size: bytes.length, width, height, time: now(), ...(proxied ? { proxied } : {}) };
  };
  const clean = async (names: (string | undefined)[]) => {
    for (const logo of names) if (logo && !book.uses(logo)) await logos.forget(logo);
  };

  async function visit(target: Target): Promise<void> {
    const { item, places, address } = target;
    const before = book.rows.get(target.id);
    const signal = AbortSignal.any([stopper.signal, AbortSignal.timeout(LONGEST)]);
    const given = address ? await loadIcon(new URL(address), { get, signal, own: () => true }) : null;
    const names: string[] = [];
    const open = (to: { host: string; port: number }, until: AbortSignal) =>
      core.plugins.open(to, item.kind === 'app' ? item.id : undefined, until);
    let page: Kept | undefined;
    for (const place of places.list) {
      const isShared = (sum: string) => place.proxied && book.shared.has(`site-${sum.slice(0, 16)}`);
      const tunnel = place.tunnel ? { host: place.url.hostname, open } : undefined;
      const seen = await searchPage(place, { get, signal, own: places.own, refused: isShared, tunnel });
      if (stopper.signal.aborted) return;
      if (!seen) continue;
      names.push(...seen.names);
      if (seen.icon) page = await keep(seen.icon, place.proxied);
      if (page || !place.proxied) break;
    }
    const ids = item.from.map(({ id }) => id);
    const name = isTechnical(target.name, ids) ? spellingOf(target.name, names) : undefined;
    const failed = !page && !given;
    const row: Row = {
      ...{ sign: target.sign, looked: now(), failed },
      ...(item.image ? { image: item.image } : {}),
      ...(target.logo ? { over: target.logo } : {}),
      ...(given && address ? { given: await keep(given, false), address } : {}),
      ...(given || !before?.given || before.address !== address ? {} : { given: before.given, address }),
      ...(page ? { page } : before?.page && !book.shared.has(before.page.logo) ? { page: before.page } : {}),
      ...(name
        ? { name, from: target.name }
        : before?.name && !names.length
          ? { name: before.name, from: before.from }
          : {}),
    };
    book.put(target.id, row, now());
    log.debug('Looked for an icon', { item: target.id, found: (row.given ?? row.page)?.source ?? 'none' });
    dress(target);
    await clean([before?.page?.logo, before?.given?.logo]);
  }

  const isDue = ({ id, sign }: Target) => {
    const row = book.rows.get(id);
    if (!row || row.looked === 0) return true;
    const age = now() - row.looked;
    if (row.sign !== sign) return age >= settles;
    return age >= (row.failed ? DAY : FRESH);
  };
  const wants = (target: Target) =>
    !resting.has(target.item.state ?? '') &&
    (target.chosen || !isReal(target)) &&
    (target.places.list.length > 0 || target.address !== undefined);

  async function review(): Promise<void> {
    await logos.ready();
    const scene = readScene();
    const targets = kinds.flatMap((kind) => items.all(kind).map((item) => targetOf(item, scene)));
    for (const target of targets) {
      dress(target);
      if (book.rows.has(target.id) && now() - book.seenAt(target.id) > HOUR) book.touch(target.id, now());
    }
    if (now() - began > HOUR / 6)
      for (const [id, { page, given }] of [...book.rows])
        if (now() - book.seenAt(id) > DAY) {
          book.drop(id);
          await clean([page?.logo, given?.logo]);
        }
    if (!isOn()) return;
    const wanted = targets.filter(wants);
    const due = wanted.filter(isDue);
    await inTurn(due, AT_ONCE, async (target) => {
      if (stopper.signal.aborted) return;
      await visit(target).catch((error) => log.warn('An icon could not be looked up', { item: target.id, error }));
    });
    const hidden = new Set(book.unmask(now()));
    for (const target of targets) if (hidden.has(target.id)) dress(target);
    if (hidden.size) again = true;
    else if (wanted.some((target) => book.rows.get(target.id)?.sign !== target.sign))
      settling ??= setTimeout(() => {
        settling = undefined;
        void start();
      }, settles).unref();
  }
  const start = (): Promise<void> => {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await review();
      } while (again && !stopper.signal.aborted);
    })()
      .catch((error) => log.error('Icons could not be looked up', { error }))
      .finally(() => {
        running = undefined;
      });
    return running;
  };
  function later(): void {
    const wait = options.soon ?? (now() - began < STARTING ? SOON : CALM);
    waiting ??= setTimeout(() => {
      waiting = undefined;
      void start();
    }, wait).unref();
  }

  core.api.handle({
    'items.icon': async ({ kind, id }, { me }) => {
      const item = items.one(kind, id);
      if (!item || !core.access.sees(me, item) || !kinds.includes(kind)) return { logo: null };
      core.access.check(me, 'change', kind === 'app' ? id : item.app);
      const target = targetOf(item, readScene());
      const row = book.rows.get(target.id);
      const fresh = row && (row.page || now() - row.looked < settles);
      if (!fresh && isOn() && !config.demo) await visit(target);
      return { logo: book.rows.get(target.id)?.page?.logo ?? null };
    },
  });

  return {
    name: 'icons',
    start() {
      if (config.demo) return;
      for (const [id, row] of book.rows) {
        const at = id.indexOf('/');
        const found = row.given ?? row.page;
        const [kind, own] = [id.slice(0, at), id.slice(at + 1)];
        items.dress(kind, own, {
          ...(row.page ? { page: row.page.logo } : {}),
          ...(found ? { logo: found.logo, over: row.over } : {}),
          ...(row.name ? { name: row.name, from: row.from } : {}),
        });
      }
      const watched = new Set([...kinds, 'route', 'part']);
      stops.push(
        core.bus.on('items', ({ kind, set, gone }) => {
          if (watched.has(kind) && (set.length || gone.length)) later();
        }),
        core.bus.on('settings', ({ settings, before }) => {
          if (settings.icons && !before.icons) later();
        }),
      );
      const timer = setInterval(() => later(), HOUR).unref();
      stops.push(() => clearInterval(timer));
      later();
    },
    async stop() {
      for (const stop of stops.splice(0)) stop();
      stopper.abort();
      clearTimeout(waiting);
      clearTimeout(settling);
      await running;
    },
  };
};
