import type { Board, FileFault, Placed, Size } from '@labstead/protocol';
import { boardSchema } from '@labstead/protocol';
import type { Json } from '@labstead/sdk';
import type { FileSection } from '../core.ts';
import type { OwnBoards } from './index.ts';

const sizes: Record<Size, string> = { '1x1': 'small', '2x1': 'medium', '2x2': 'large' };
const sizeOf = (name: string | undefined) =>
  (Object.keys(sizes) as Size[]).find((size) => sizes[size] === (name ?? 'medium'));
const short = /^([\w./-]+)(?::([^\s#"]+))?(?:#([\w-]+))?(?:\s+(small|medium|large))?(?:\s+"([^"]*)")?$/;

const widgetText = (widget: Placed): Json => {
  const title = widget.title ? ` "${widget.title}"` : '';
  const text = `${widget.kind}${widget.source ? `:${widget.source}` : ''}${widget.style ? `#${widget.style}` : ''}${widget.size === '2x1' ? '' : ` ${sizes[widget.size]}`}${title}`;
  if (widget.warn === undefined && !widget.options && short.test(text)) return text;
  return {
    widget: widget.kind,
    ...(widget.source ? { source: widget.source } : {}),
    ...(widget.style ? { style: widget.style } : {}),
    ...(widget.size === '2x1' ? {} : { size: sizes[widget.size] }),
    ...(widget.title ? { title: widget.title } : {}),
    ...(widget.warn === undefined ? {} : { warn: widget.warn }),
    ...(widget.options ? { options: widget.options } : {}),
  };
};
const readWidget = (value: Json): Omit<Placed, 'id'> => {
  if (typeof value === 'string') {
    const [, kind, source, style, size, title] = short.exec(value.trim()) ?? [];
    if (!kind) throw new Error(`Unknown widget “${value}”`);
    return {
      kind,
      size: sizeOf(size)!,
      ...(source ? { source } : {}),
      ...(style ? { style } : {}),
      ...(title ? { title } : {}),
    };
  }
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.widget !== 'string')
    throw new Error('Expected the name of a widget');
  const { widget, size, ...rest } = value;
  const known = sizeOf(size as string | undefined);
  if (!known) throw new Error('Use small, medium, large');
  return { ...rest, kind: widget, size: known } as Omit<Placed, 'id'>;
};
const withoutIds = (board: Board) => ({ ...board, widgets: board.widgets.map(({ id, ...widget }) => widget) });

export const pagesSection = (boards: OwnBoards): FileSection => ({
  key: 'pages',
  write: () =>
    Object.fromEntries(
      boards
        .all()
        .map((page) => [
          page.id,
          page.auto
            ? 'automatic'
            : { name: page.name, ...(page.icon ? { icon: page.icon } : {}), widgets: page.widgets.map(widgetText) },
        ]),
    ),
  read(value, line) {
    const faults: FileFault[] = [];
    const before = boards.all();
    if (value === undefined) return { faults, changes: [], apply() {} };
    if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.keys(value).length)
      return { faults: [{ line: line('pages'), text: 'At least one page is required' }], changes: [], apply() {} };

    const pages = Object.entries(value).flatMap(([id, one]): Board[] => {
      const known = before.find((page) => page.id === id);
      const fail = (text: string, ...path: (string | number)[]) =>
        void faults.push({ line: line('pages', id, ...path), text });
      if (one === 'automatic') {
        if (known?.auto) return [known];
        const made = boards.made();
        const [page] = made?.list().some((option) => option.id === id) ? made.make([id]) : [];
        if (page) return [page];
        fail(`“${id}” has no automatic layout`);
        return [];
      }
      if (!one || typeof one !== 'object' || Array.isArray(one)) {
        fail('Use automatic, or a list of widgets below the page');
        return [];
      }
      for (const key of Object.keys(one))
        if (!['name', 'icon', 'widgets'].includes(key)) fail(`Unknown setting “${key}”`, key);
      if (one.widgets !== undefined && one.widgets !== null && !Array.isArray(one.widgets))
        fail('Expected a list of widgets', 'widgets');
      const old = known ? [...known.widgets] : [];
      const taken = new Set<string>();
      const widgets = (Array.isArray(one.widgets) ? one.widgets : []).flatMap((text, at): Placed[] => {
        try {
          const widget = readWidget(text);
          const same = old.findIndex(
            (now) => now.kind === widget.kind && now.source === widget.source && !taken.has(now.id),
          );
          const base = [id, widget.kind, widget.source].filter(Boolean).join('-').slice(0, 100);
          let name = same < 0 ? base : old[same]!.id;
          for (let count = 1; taken.has(name); count++) name = `${base}-${count}`;
          taken.add(name);
          return [{ id: name, ...widget }];
        } catch (error) {
          fail((error as Error).message, 'widgets', at);
          return [];
        }
      });
      const read = boardSchema.safeParse({
        id,
        name: String(one.name ?? known?.name ?? id),
        ...(one.icon ? { icon: String(one.icon) } : {}),
        widgets,
      });
      if (!/^[\w-]+$/.test(id)) fail(`Use letters, numbers and dashes for “${id}”`);
      if (read.success) return [read.data];
      const [issue] = read.error.issues;
      fail(`${issue!.path.join('.')}: ${issue!.message}`, ...(issue!.path as (string | number)[]));
      return [];
    });

    const names = (list: Board[]) => list.map((page) => page.id);
    const changes = [
      ...pages.filter((page) => !names(before).includes(page.id)).map((page) => `New page ${page.name}`),
      ...before.filter((page) => !names(pages).includes(page.id)).map((page) => `Remove page ${page.name}`),
      ...pages
        .filter((page) => {
          const old = before.find((now) => now.id === page.id);
          return old && old !== page && JSON.stringify(withoutIds(old)) !== JSON.stringify(withoutIds(page));
        })
        .map((page) => `Change page ${page.name}`),
    ];
    if (!changes.length && names(pages).join() !== names(before).join()) changes.push('Change the order of the pages');
    return {
      faults,
      changes,
      apply() {
        if (changes.length) boards.replace(pages);
      },
    };
  },
});
