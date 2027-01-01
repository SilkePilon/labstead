import type { Board, Placed, Size, Wishes } from '@labstead/protocol';
import { compose } from '@labstead/protocol/compose';
import type { Item, Page } from '@labstead/sdk';
import type { Core, PageMaker } from '../../core.ts';
import type { App } from '../apps/rules.ts';
import { fillers, general, type PagePlan, plans } from './plans.ts';
import { fitSize, type Read, type Shelved, shelf, sizesOfShelf } from './shelf.ts';

const OWN = 5;
const SHOWN = { cols: 10, rows: 4 };
const ENOUGH = 24;
const cells: Record<Size, number> = { '1x1': 1, '2x1': 2, '2x2': 4 };
const sizes: Record<string, Size> = { '-': '1x1', '': '2x1', '+': '2x2' };
const word = /^([\w:./]+?)([-+]?)(?:@([\w./-]+?))?(?:\*(\d+))?(?:#(\w+))?$/;

interface Wish {
  kind: string;
  size: Size;
  source?: string;
  many: number;
  style?: string;
}
function readWish(text: string): Wish | undefined {
  const [, kind, mark = '', source, many, style] = word.exec(text) ?? [];
  if (!kind) return undefined;
  return {
    kind,
    size: sizes[mark]!,
    many: many ? Number(many) : 1,
    ...(source ? { source } : {}),
    ...(style ? { style } : {}),
  };
}
const wishes = (line = '') =>
  line
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((text) => readWish(text) ?? []);

type Sized = Item & {
  size?: number;
  used?: number;
  cpu?: number;
  memory?: number;
  order?: number;
  takesApps?: boolean;
  host?: string;
  room?: string;
  type?: string;
};

export const createMaker = (
  core: Core,
): PageMaker & { ready(): Board[]; plans(): PagePlan[]; build(plan: PagePlan): Board } => {
  const isOn = (plugin: string) => core.plugins.state(plugin)?.on === true;
  const read: Read = (kind) => core.items.all(kind);
  const seen = new Set<string>();
  const isSupplied = (kind: string) =>
    core.plugins
      .connections()
      .some(({ plugin, state }) => state === 'connected' && core.plugins.loaded(plugin)?.entry.provides.includes(kind));
  const amountOf = ({ reads, by, counts }: Shelved, kind: string, style?: string) => {
    const check = (style && shelf[kind]!.looks?.[style]) || counts;
    return read(by ?? reads!).filter((item) => check?.(item, read) ?? true).length;
  };
  function isFilled(kind: string, style?: string): boolean {
    const known = shelf[kind];
    if (!known?.reads) return kind !== 'assistant' || core.settings.get().assistant.on;
    const key = `${kind} ${style ?? ''}`;
    if (amountOf(known, kind, style) >= (known.least ?? 1) && (!known.grows || core.config.demo)) seen.add(key);
    return seen.has(key) || Boolean(known.passes && !core.config.demo && isSupplied(known.reads));
  }

  function helpers(kind: string): string[] {
    const apps = new Set<string>();
    for (const connection of core.plugins.connections()) {
      if (!connection.app || connection.state === 'off') continue;
      if (core.plugins.loaded(connection.plugin)?.entry.provides.includes(kind)) apps.add(connection.app);
    }
    return [...apps];
  }
  function busiest(): string[] {
    const weight = (app: Sized) => app.memory ?? 0;
    const apps = (core.items.all('app') as (App & Sized)[]).filter(
      (app) => app.state !== 'stopped' && app.origin !== 'link',
    );
    return apps.sort((a, b) => weight(b) - weight(a) || a.id.localeCompare(b.id)).map(({ id }) => id);
  }
  function lampsPerRoom(): string[] {
    const lamps = (core.items.all('light') as Sized[]).filter(({ type }) => type !== 'plug');
    lamps.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.id.localeCompare(b.id));
    const rooms = [...Map.groupBy(lamps, ({ room, id }) => room ?? id).values()].map((list) =>
      list.toSorted((a, b) => Number(b.type === 'group') - Number(a.type === 'group')),
    );
    const longest = Math.max(0, ...rooms.map(({ length }) => length));
    return Array.from({ length: longest }, (_, place) => rooms.flatMap((list) => list[place]?.id ?? [])).flat();
  }
  function sourcesFor(of: string, hint: string): string[] {
    if (of === 'app') return hint === 'busy' ? busiest() : helpers(hint);
    if (of === 'light') return lampsPerRoom();
    const items = core.items.all(of) as Sized[];
    if (hint === 'large')
      return [...items]
        .sort((a, b) => (b.size ?? b.used ?? 0) - (a.size ?? a.used ?? 0) || a.id.localeCompare(b.id))
        .map(({ id }) => id);
    const order =
      of === 'machine'
        ? [...items].sort((a, b) => Number(Boolean(a.host)) - Number(Boolean(b.host)) || a.id.localeCompare(b.id))
        : items;
    return order.map(({ id }) => id);
  }

  const isShown = ({ counts }: Shelved, of: string, id: string) => {
    const item = core.items.one(of, id);
    return item !== undefined && (counts?.(item as Parameters<typeof counts>[0], read) ?? true);
  };
  const place = (page: string, line: string, used: Set<string>): Placed[] =>
    wishes(line).flatMap((wish): Placed[] => {
      const known = shelf[wish.kind];
      const own = wish.kind.includes(':') ? isOn(wish.kind.split(':')[0]!) : known && isFilled(wish.kind, wish.style);
      if (!own) return [];
      const few = wish.size === '2x2' && known?.large !== undefined && amountOf(known, wish.kind) < known.large;
      const size = known ? fitSize(known.sizes, few ? '2x1' : wish.size) : wish.size;
      if (few && size === '2x2') return [];
      const put = (source?: string): Placed[] => {
        const mark = `${wish.kind} ${source ?? ''} ${source ? '' : (wish.style ?? '')}`;
        if (used.has(mark)) return [];
        used.add(mark);
        const id = [page, wish.kind, source, wish.style].filter(Boolean).join('-').slice(0, 120);
        return [
          { id, kind: wish.kind, size, ...(source ? { source } : {}), ...(wish.style ? { style: wish.style } : {}) },
        ];
      };
      const { of } = known ?? {};
      if (!of) return put(wish.source);
      const named =
        wish.source && core.items.one(of, wish.source) ? [wish.source] : sourcesFor(of, wish.source ?? 'any');
      const placed: Placed[] = [];
      for (const source of named) {
        if (placed.length >= wish.many) break;
        if (isShown(known!, of, source)) placed.push(...put(source));
      }
      return placed;
    });

  const fromPlugins = (): PagePlan[] =>
    core.plugins.catalog().flatMap((entry) =>
      isOn(entry.id)
        ? entry.pages.map((page: Page, index): PagePlan => {
            const { name, icon, first = '', large = '', more = '' } = page;
            return { id: `${entry.id}-${index + 1}`, name, icon, wants: [], first, large, more };
          })
        : [],
    );
  const all = () => {
    const names = new Set(plans.map(({ name }) => name.toLowerCase()));
    return [...plans, ...fromPlugins().filter(({ name }) => !names.has(name.toLowerCase()))];
  };

  const sizesOf = ({ kind }: Placed) => sizesOfShelf(kind);
  const composed = (plan: Wishes, cols = SHOWN.cols, rows = SHOWN.rows) => compose(plan, cols, rows, sizesOf);
  function wishesOf(plan: PagePlan): Wishes {
    const used = new Set<string>();
    const first = place(plan.id, plan.first, used);
    const wanted = place(plan.id, plan.large, used);
    const large = wanted.filter(({ size }) => size === '2x2');
    const small = wanted.filter(({ size }) => size !== '2x2');
    const more = [...small, ...place(plan.id, plan.more, used), ...place(plan.id, fillers, used)];
    return { first, large, more };
  }
  function build(plan: PagePlan): Board {
    const made = wishesOf(plan);
    return { id: plan.id, name: plan.name, icon: plan.icon, widgets: composed(made), auto: true, wishes: made };
  }
  const isWorth = ({ wants, least = 1 }: PagePlan, { wishes: made }: Board) => {
    const own = [...made!.first, ...made!.large, ...made!.more].filter(({ kind }) => !general.has(kind));
    const wanted = (kind: string) =>
      read(kind).length >= least || (kind !== 'machine' && !core.config.demo && isSupplied(kind));
    return own.length >= OWN && (wants.length === 0 || wants.some(wanted));
  };
  const ready = () =>
    all()
      .map((plan) => ({ plan, board: build(plan) }))
      .filter(({ plan, board }) => plan.id === 'home' || isWorth(plan, board));

  return {
    plans: all,
    build,
    ready: () => ready().map(({ board }) => board),
    list: () =>
      ready().map(({ plan, board }) => ({
        id: plan.id,
        name: plan.name,
        icon: plan.icon,
        widgets: board.widgets.length,
        sizes: board.widgets.map(({ size }) => size),
      })),
    make(ids) {
      const made = ready();
      if (ids === null) return made.filter(({ plan }) => plan.id === 'home').map(({ board }) => board);
      return ids.flatMap((id) => made.find(({ plan }) => plan.id === id)?.board ?? []);
    },
  };
};
export type Maker = ReturnType<typeof createMaker>;

export function createPageAdder(core: Core, maker: Maker) {
  const added = new Set(core.boards.all().map(({ id }) => id));
  return () => {
    const missing = maker.list().flatMap(({ id }) => (added.has(id) ? [] : [id]));
    for (const board of maker.make(missing)) {
      added.add(board.id);
      core.boards.put(board);
    }
    if (missing.length) core.boards.sort(maker.plans().map(({ id }) => id));
  };
}

const idsOf = ({ widgets, wishes: made }: Board) =>
  new Set([...(made ? [...made.first, ...made.large, ...made.more] : widgets)].map(({ id }) => id));
const cellsOf = (widgets: readonly Placed[]) => widgets.reduce((sum, { size }) => sum + cells[size], 0);

export function refreshPages(core: Core, maker: Maker, settled = false): number {
  const known = new Map(maker.plans().map((plan) => [plan.id, plan]));
  let changed = 0;
  for (const board of core.boards.all()) {
    const plan = board.auto ? known.get(board.id) : undefined;
    if (!plan || (settled && cellsOf(board.widgets) >= ENOUGH)) continue;
    const next = { ...maker.build(plan), name: board.name, ...(board.icon ? { icon: board.icon } : {}) };
    const old = idsOf(board);
    if ([...idsOf(next)].every((id) => old.has(id))) continue;
    core.boards.put(next);
    changed++;
  }
  return changed;
}
