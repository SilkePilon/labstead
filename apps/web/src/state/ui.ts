import { signal } from './signal';

export interface View {
  name: string;
  id?: string;
  tab?: string;
}
export type Panel = 'add' | 'ground' | 'page';
export interface Open {
  from: string | null;
  trail: View[];
  turn: number;
  closing?: boolean;
}
export interface Light {
  peak: number;
  y: number;
  wide: number;
  tall: number;
}
export interface Ui {
  cols: number;
  rows: number;
  page: string | null;
  editing: boolean;
  panel: Panel | null;
  selected: string | null;
  fresh: string | null;
  open: Open | null;
  preview: 'warn' | 'bad' | null;
  spark: { x: number; y: number } | null;
  light: Light | null;
  wave: number;
}

export const columnsFor = (width: number) =>
  width >= 2000 ? 12 : width >= 1680 ? 10 : width >= 1350 ? 8 : width >= 1010 ? 6 : width >= 664 ? 4 : 2;
const TALL = 860;
export const rowsFor = (height: number) => (height >= TALL ? 4 : 3);
export const ui = signal<Ui>({
  cols: typeof innerWidth === 'number' ? columnsFor(innerWidth) : 6,
  rows: typeof innerHeight === 'number' ? rowsFor(innerHeight) : 3,
  page: null,
  editing: false,
  panel: null,
  selected: null,
  fresh: null,
  open: null,
  preview: null,
  spark: null,
  light: null,
  wave: 0,
});
export const useUi = ui.use;
export const calm = { editing: false, panel: null, selected: null } as const;
export const pulse = () => ui.set(({ wave }) => ({ wave: wave + 1 }));

export function watchColumns() {
  const read = () => {
    const cols = columnsFor(innerWidth);
    const rows = rowsFor(innerHeight);
    const now = ui.get();
    if (cols !== now.cols || rows !== now.rows) ui.set({ cols, rows });
  };
  read();
  addEventListener('resize', read);
  return () => removeEventListener('resize', read);
}

let place: Partial<View> = {};
let drawn: Open | null = null;
export const onDrawn = (open: Open | null) => void (drawn = open);
export const keepPlace = (now: Partial<View>) => {
  if (drawn !== ui.get().open) return;
  place = now;
  tellPlace();
};
let tellPlace = () => {};
export const onPlace = (run: () => void) => void (tellPlace = run);
export const placeNow = () => place;

const RECENT = 'recent';
export const recent = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT) ?? '[]') as string[];
  } catch {
    return [];
  }
};
const remember = ({ name, id }: View) => {
  if (!id) return;
  const key = `${name}/${id}`;
  try {
    localStorage.setItem(RECENT, JSON.stringify([key, ...recent().filter((old) => old !== key)].slice(0, 6)));
  } catch {
    return;
  }
};

const settled = (trail: View[]) => {
  const last = { ...trail.at(-1)!, ...place };
  place = {};
  return [...trail.slice(0, -1), last];
};
let turns = 0;
export function openView(view: View, from: string | null = null) {
  place = {};
  remember(view);
  ui.set({ open: { from, trail: [view], turn: ++turns } });
}
export function pushView(view: View) {
  const { open } = ui.get();
  if (!open || open.closing) return openView(view);
  remember(view);
  ui.set({ open: { ...open, trail: [...settled(open.trail), view] } });
}
export function popView() {
  const { open } = ui.get();
  if (!open || open.trail.length < 2) return;
  place = {};
  ui.set({ open: { ...open, trail: open.trail.slice(0, -1) } });
}
export const closeView = () => ui.set(({ open }) => (open ? { open: { ...open, closing: true } } : {}));
export const showTrail = (trail: View[]) => {
  const { open } = ui.get();
  if (!trail.length) return closeView();
  const now = { ...open?.trail.at(-1), ...place };
  const next = trail.at(-1)!;
  const other = now.name === next.name && now.id === next.id && now.tab !== next.tab;
  place = {};
  if (!open || open.closing) ui.set({ open: { from: null, trail, turn: ++turns } });
  else ui.set({ open: { ...open, trail, turn: other ? ++turns : open.turn } });
};
