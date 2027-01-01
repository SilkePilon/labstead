import { type Board, boardSchema } from '@labstead/protocol';
import type { Boards, Module, PageMaker, Who } from '../core.ts';
import type { Foundation } from '../foundation.ts';
import { Problem } from '../problem.ts';
import { pagesSection } from './file.ts';

const MOST_PAGES = 40;
export interface OwnBoards extends Boards {
  seen(who: Who): Board[];
  made(): PageMaker | null;
  replace(boards: Board[]): void;
  module: Module;
}

export const createBoards = (core: Foundation): OwnBoards => {
  const { db } = core;
  const log = core.log('boards');
  db.migrate([
    {
      id: 'boards-1',
      sql: 'CREATE TABLE boards_pages (id TEXT PRIMARY KEY, place INTEGER NOT NULL, page TEXT NOT NULL) WITHOUT ROWID;',
    },
  ]);
  let maker: PageMaker | null = null;
  let pages = db
    .all<{ id: string; page: string }>('SELECT id, page FROM boards_pages ORDER BY place')
    .flatMap(({ id, page }) => {
      try {
        return [boardSchema.parse(JSON.parse(page))];
      } catch (error) {
        log.warn('A stored page is not valid and is left out', { page: id, error });
        return [];
      }
    });
  const write = (next: Board[]) => {
    db.batch(() => {
      db.run('DELETE FROM boards_pages');
      for (const [place, page] of next.entries())
        db.run('INSERT INTO boards_pages (id, place, page) VALUES (?, ?, ?)', page.id, place, JSON.stringify(page));
    });
    pages = next;
  };
  const placed = (board: Board): Board => ({ ...board, order: pages.findIndex(({ id }) => id === board.id) });
  const checked = ({ order: _, ...board }: Board): Board => {
    const ids = [...board.widgets, ...Object.values(board.wishes ?? {}).flat()].map((widget) => widget.id);
    if (new Set(board.widgets.map((widget) => widget.id)).size !== board.widgets.length)
      throw new Problem(422, 'widgets', 'Two widgets on this page have the same id');
    if (!/^[\w-]+$/.test(board.id)) throw new Problem(422, 'page', `"${board.id}" can not be used as the id of a page`);
    if (ids.length > 400) throw new Problem(422, 'widgets', 'Too many widgets on this page');
    return board;
  };
  const shown = (who: Who, page: Board): Board => {
    const board = placed(page);
    const { apps } = who.me;
    if (!apps) return board;
    const hidden = ({ source }: { source?: string }) => {
      const app = source && core.items.one('app', source.replace(/^app:/, ''));
      return Boolean(app && !apps.includes(app.id));
    };
    const keep = <T extends { source?: string }>(list: T[]) => list.filter((widget) => !hidden(widget));
    return {
      ...board,
      widgets: keep(board.widgets),
      ...(board.wishes
        ? {
            wishes: { first: keep(board.wishes.first), large: keep(board.wishes.large), more: keep(board.wishes.more) },
          }
        : {}),
    };
  };
  const note = (who: Who, what: string) => core.audit.add({ who: who.me, what, result: 'done' });

  const boards: OwnBoards = {
    all: () => pages,
    seen: (who) => pages.map((page) => shown(who, page)),
    made: () => maker,
    put(board) {
      const page = checked(boardSchema.parse(board));
      const known = pages.some(({ id }) => id === page.id);
      if (!known && pages.length >= MOST_PAGES) throw new Problem(422, 'pages', `Use ${MOST_PAGES} pages or fewer`);
      write(known ? pages.map((now) => (now.id === page.id ? page : now)) : [...pages, page]);
      core.live.put('boards', [page]);
      return placed(page);
    },
    replace(next) {
      if (next.length > MOST_PAGES) throw new Problem(422, 'pages', `Use ${MOST_PAGES} pages or fewer`);
      write(next.map((page) => checked(boardSchema.parse(page))));
      core.live.again('boards');
    },
    sort(ids) {
      const wanted = new Map(ids.map((id, at) => [id, at]));
      boards.replace([...pages].sort((a, b) => (wanted.get(a.id) ?? MOST_PAGES) - (wanted.get(b.id) ?? MOST_PAGES)));
    },
    maker(next) {
      maker = next;
    },
    module: {
      name: 'boards',
      start() {
        if (!pages.length && maker) {
          const first = maker.make(null);
          if (first.length) write(first.slice(0, MOST_PAGES));
        }
      },
    },
  };
  core.settings.section(pagesSection(boards));
  core.live.source('boards', () => pages);
  core.live.shape('boards', shown);
  core.api.handle({
    'boards.save': (board, who) => {
      if (who.me.apps)
        throw new Problem(403, 'blocked', 'This account only sees selected apps and can not change pages');
      const known = pages.some(({ id }) => id === board.id);
      const page = boards.put(board);
      if (!known) note(who, `Added the page ${page.name}`);
      return page;
    },
    'boards.order': ({ ids }, who) => {
      boards.sort(ids);
      note(who, 'Changed the order of the pages');
    },
    'boards.remove': ({ id }, who) => {
      const page = pages.find((one) => one.id === id);
      if (!page) throw new Problem(404, 'page', 'This page does not exist anymore');
      if (pages.length === 1) throw new Problem(409, 'page', 'At least one page is required');
      write(pages.filter((one) => one !== page));
      core.live.put('boards', pages, [id]);
      note(who, `Removed the page ${page.name}`);
    },
    'setup.pages': () => maker?.list() ?? [],
    'setup.finish': ({ pages: chosen }, who) => {
      if (chosen && maker) {
        const made = maker.make(chosen);
        if (made.length) boards.replace(made);
      }
      core.settings.finish();
      note(who, 'Finished the setup');
    },
  });
  return boards;
};
