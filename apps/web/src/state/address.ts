import { isView } from '../open/views';
import { boardsNow, showPage } from './pages';
import { onPlace, placeNow, showTrail, ui, type View } from './ui';

export interface Spot {
  page: string;
  trail: View[];
}
const write = (part: string | undefined) =>
  part ? encodeURIComponent(part).replaceAll('%3A', ':').replaceAll('%40', '@') : '-';
const read = (part: string | undefined) => {
  if (!part || part === '-') return undefined;
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};
export const viewPath = ({ name, id, tab }: View) =>
  [name, ...(id || tab ? [write(id)] : []), ...(tab ? [write(tab)] : [])].join('/');
export function readView(path: string): View | null {
  const [name, id, tab] = path.replace(/^\/+/, '').split('/');
  return name ? { name, id: read(id), tab: read(tab) } : null;
}
export const addressOf = ({ page, trail }: Spot) =>
  `#${encodeURIComponent(page)}${trail.length ? `/${viewPath(trail.at(-1)!)}` : ''}`;
export function readAddress(hash: string, pages: readonly string[], knows: (view: View) => boolean = () => true): Spot {
  const text = hash.replace(/^#/, '');
  const first = read(text.split('/')[0]) ?? '';
  const known = pages.includes(first);
  const view = readView(known ? text.slice(text.indexOf('/') + 1 || text.length) : text);
  return { page: known ? first : (pages[0] ?? ''), trail: view && knows(view) ? [view] : [] };
}

const sameView = (a: View | undefined, b: View | undefined) => a?.name === b?.name && a?.id === b?.id;
const same = (a: Spot, b: Spot) =>
  a.page === b.page &&
  a.trail.length === b.trail.length &&
  a.trail.every((view, i) => sameView(view, b.trail[i]) && view.tab === b.trail[i]!.tab);
const starts = (short: Spot, long: Spot) =>
  short.page === long.page &&
  short.trail.length < long.trail.length &&
  short.trail.every((view, i) => sameView(view, long.trail[i]));
export type Move =
  { type: 'none' } | { type: 'back'; by: number } | { type: 'replace' } | { type: 'push'; spots: Spot[] };
export function plan(stack: readonly Spot[], at: number, goal: Spot, quick = false): Move {
  const now = stack[at]!;
  if (same(now, goal)) return { type: 'none' };
  if (starts(goal, now)) {
    const by = now.trail.length - goal.trail.length;
    const back = stack[at - by];
    return back && back.page === goal.page && back.trail.length === goal.trail.length
      ? { type: 'back', by }
      : { type: 'replace' };
  }
  if (starts(now, goal))
    return {
      type: 'push',
      spots: goal.trail
        .slice(now.trail.length)
        .map((_, i) => ({ page: goal.page, trail: goal.trail.slice(0, now.trail.length + i + 1) })),
    };
  return now.page === goal.page || quick ? { type: 'replace' } : { type: 'push', spots: [goal] };
}

const QUICK = 900;
let stack: Spot[] = [];
let at = 0;
let moving = false;
let changed = -Infinity;

const here = () =>
  readAddress(
    location.hash,
    boardsNow().map((board) => board.id),
    isView,
  );
const wanted = (): Spot => {
  const { page, open } = ui.get();
  const trail =
    open && !open.closing
      ? open.trail.map((view, i) => (i === open.trail.length - 1 ? { ...view, ...placeNow() } : view))
      : [];
  return { page: page ?? '', trail };
};
function settle() {
  if (moving || !stack.length) return;
  const goal = wanted();
  if (!goal.page) return;
  const paged = goal.page !== stack[at]!.page;
  const move = plan(stack, at, goal, paged && performance.now() - changed < QUICK);
  if (paged) changed = performance.now();
  if (move.type === 'back') {
    moving = true;
    history.go(-move.by);
  } else if (move.type === 'replace') {
    stack[at] = goal;
    history.replaceState({ at }, '', addressOf(goal));
  } else if (move.type === 'push')
    for (const spot of move.spots) {
      stack = [...stack.slice(0, ++at), spot];
      history.pushState({ at }, '', addressOf(spot));
    }
}
function arrive(event: PopStateEvent) {
  const to = (event.state as { at?: number } | null)?.at;
  const known = to === undefined ? undefined : stack[to];
  if (moving) {
    moving = false;
    if (known) at = to!;
    return settle();
  }
  const spot = known ?? here();
  if (known) at = to!;
  else {
    stack = [...stack.slice(0, ++at), spot];
    history.replaceState({ at }, '', addressOf(spot));
  }
  moving = true;
  if (spot.page !== ui.get().page) showPage(spot.page);
  const { open } = ui.get();
  if (spot.trail.length || (open && !open.closing)) showTrail(spot.trail);
  moving = false;
  settle();
}

export function startAddress() {
  const spot = here();
  stack = [spot];
  at = 0;
  moving = false;
  showPage(spot.page);
  if (spot.trail.length) showTrail(spot.trail);
  history.replaceState({ at }, '', addressOf(spot));
  const stop = ui.listen(settle);
  onPlace(settle);
  addEventListener('popstate', arrive);
  return () => {
    stop();
    onPlace(() => {});
    removeEventListener('popstate', arrive);
    stack = [];
  };
}
