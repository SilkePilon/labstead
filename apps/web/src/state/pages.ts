import { layoutOf } from '@labstead/protocol/compose';
import { useEffect, useMemo } from 'react';
import { run } from '../live/call';
import { useDoc, useList } from '../live/hooks';
import { useInside } from '../live/session';
import { fill, hold, listOf, put, release, take } from '../live/topics';
import { isOffered } from '../widgets/offer';
import { widgetOf } from '../widgets/registry';
import type { Board, Placed, Wishes } from './boards';
import { signal } from './signal';
import { calm, ui, useUi } from './ui';

const PAUSE = 500;
const AGAIN = 4000;
export const saving = signal<{ failed: boolean }>({ failed: false });
const jobs = new Map<string, { timer?: ReturnType<typeof setTimeout>; busy: boolean; again: boolean }>();
const past = signal<{ steps: readonly (readonly Board[])[] }>({ steps: [] });

let sorted: { from: readonly Board[]; to: readonly Board[] } = { from: [], to: [] };
const inOrder = (from: readonly Board[]) => {
  if (sorted.from !== from)
    sorted = { from, to: [...from].sort((a, b) => (a.order ?? from.length) - (b.order ?? from.length)) };
  return sorted.to;
};
export const boardsNow = () => inOrder(listOf('boards'));
export const useBoards = () => inOrder(useList('boards'));
export const usePast = () => past.use(({ steps }) => steps.length);

async function send(id: string) {
  const job = jobs.get(id)!;
  const board = boardsNow().find((one) => one.id === id);
  if (job.busy) return void (job.again = true);
  job.busy = true;
  job.again = false;
  let wait = 0;
  try {
    if (board) await run('boards.save', board);
    else await run('boards.remove', { id });
    saving.set({ failed: false });
  } catch {
    saving.set({ failed: true });
    job.again = true;
    wait = AGAIN;
  }
  job.busy = false;
  if (job.again) job.timer = setTimeout(() => send(id), wait);
  else {
    release('boards', id);
    jobs.delete(id);
  }
}
function save(id: string) {
  hold('boards', id);
  const job = jobs.get(id) ?? { busy: false, again: false };
  jobs.set(id, job);
  clearTimeout(job.timer);
  job.timer = setTimeout(() => send(id), PAUSE);
}
export function writeBoard(board: Board) {
  save(board.id);
  put('boards', board);
}
export function dropBoard(id: string) {
  save(id);
  take('boards', id);
}

export const currentBoard = (): Board | undefined => {
  const all = boardsNow();
  const { page } = ui.get();
  return all.find((board) => board.id === page) ?? all[0];
};
export const showPage = (id: string) => {
  const all = boardsNow();
  ui.set({ ...calm, page: all.some((board) => board.id === id) ? id : (all[0]?.id ?? null) });
};

const only = (list: readonly Placed[]) => list.filter((widget) => isOffered(widget.kind, widget.source));
const sizesOf = ({ kind, source }: Placed) => widgetOf(kind, source)?.sizes;
const arranged = ({ first, large, more }: Wishes, cols: number, rows: number) =>
  layoutOf({ first: only(first), large: only(large), more: only(more) }, cols, rows, sizesOf);
export const composed = (wishes: Wishes, cols: number, rows: number) => arranged(wishes, cols, rows).widgets;
export const widgetsOf = (board: Board, cols: number, rows = ui.get().rows): Placed[] =>
  board.wishes && board.auto ? composed(board.wishes, cols, rows) : board.widgets;
export const shownOn = (board: Board, cols: number, rows?: number) => only(widgetsOf(board, cols, rows));
export const currentWidgets = () => {
  const board = currentBoard();
  return board ? widgetsOf(board, ui.get().cols) : [];
};

export function useOffers() {
  const kinds = useDoc('kinds');
  const plugins = useList('plugins');
  const made = useList('made');
  const settings = useDoc('settings');
  const catalog = useInside((boot) => boot.catalog, null);
  return useMemo(() => ({}), [kinds, plugins, made, settings?.assistant.on, catalog]);
}
export function usePage() {
  const boards = useBoards();
  const page = useUi((now) => now.page);
  const cols = useUi((now) => now.cols);
  const rows = useUi((now) => now.rows);
  const editing = useUi((now) => now.editing);
  const offers = useOffers();
  const board = boards.find((one) => one.id === page) ?? boards[0];
  useEffect(() => {
    if (board && board.id !== page) ui.set({ page: board.id });
  }, [board?.id, page]);
  const layout = useMemo(() => {
    if (!board) return { cols, widgets: [] };
    if (board.wishes && board.auto) return arranged(board.wishes, cols, rows);
    return { cols, widgets: only(board.widgets) };
  }, [board, cols, rows, offers]);
  return { board, widgets: layout.widgets, cols: editing ? cols : layout.cols };
}

export const remember = () => past.set(({ steps }) => ({ steps: [...steps.slice(-30), boardsNow()] }));
export const forgetPast = () => past.set({ steps: [] });
export function changeBoard(change: (widgets: Placed[]) => Placed[], keep = true) {
  const board = currentBoard();
  if (!board) return;
  if (keep) remember();
  const { wishes: _, auto: __, ...rest } = board;
  writeBoard({ ...rest, widgets: change(currentWidgets()) });
}
export function patchBoard(next: Partial<Board>) {
  const board = currentBoard();
  if (!board) return;
  remember();
  writeBoard({ ...board, ...next });
}
export function undo() {
  const { steps } = past.get();
  const last = steps.at(-1);
  if (!last) return;
  const now = boardsNow();
  for (const board of last) if (now.find((one) => one.id === board.id) !== board) writeBoard(board);
  for (const board of now) if (!last.some((one) => one.id === board.id)) dropBoard(board.id);
  past.set({ steps: steps.slice(0, -1) });
  const { page } = ui.get();
  ui.set({ selected: null, page: last.some((board) => board.id === page) ? page : (last[0]?.id ?? null) });
}
export function firstPage() {
  if (boardsNow().length) return;
  writeBoard({ id: 'home', name: 'Home', icon: 'home', widgets: [] });
  ui.set({ page: 'home' });
}
export function addPage() {
  remember();
  const id = `page-${crypto.getRandomValues(new Uint32Array(1))[0]!.toString(36).slice(0, 5)}`;
  writeBoard({ id, name: 'New page', widgets: [] });
  ui.set({ page: id, panel: 'page', selected: null });
}
export function orderPages(ids: string[]) {
  const place = (id: string) => (ids.includes(id) ? ids.indexOf(id) : ids.length);
  fill(
    'boards',
    boardsNow().map((board) => ({ ...board, order: place(board.id) })),
  );
  run('boards.order', { ids }).then(
    () => saving.set({ failed: false }),
    () => saving.set({ failed: true }),
  );
}
export function movePage(by: number) {
  const all = [...boardsNow()];
  const at = all.findIndex((board) => board.id === ui.get().page);
  const to = at + by;
  if (at < 0 || to < 0 || to >= all.length) return;
  all.splice(to, 0, ...all.splice(at, 1));
  orderPages(all.map(({ id }) => id));
}
export function removePage() {
  const all = boardsNow();
  const at = all.findIndex((board) => board.id === ui.get().page);
  if (at < 0 || all.length < 2) return;
  remember();
  ui.set({ page: all[at === 0 ? 1 : at - 1]!.id, selected: null });
  dropBoard(all[at]!.id);
}
