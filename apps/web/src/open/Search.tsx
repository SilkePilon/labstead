import type { Permission } from '@labstead/sdk';
import * as Dialog from '@radix-ui/react-dialog';
import { motion } from 'motion/react';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { startEditing } from '../board/Board';
import { Button } from '../components/arc/button/button';
import { useFormat } from '../format';
import { useDoc, useEvery, useMe } from '../live/hooks';
import { type AnyItem, actionsFor, kindOf } from '../live/kinds';
import { iconOf } from '../state/boards';
import { shownOn, showPage, useBoards } from '../state/pages';
import { closeView, openView, recent, useUi, type View } from '../state/ui';
import { ActionAct, Chip } from '../ui/act';
import { Icon, type IconName } from '../ui/icon';
import { ItemMark, troubleOf } from '../ui/mark';
import { Written } from '../ui/written';

interface Hit {
  id: string;
  name: string;
  note: string;
  type: string;
  bad?: boolean;
  lead: ReactNode;
  words: string;
  run: () => void;
  act?: ReactNode;
}
const SIZE = 36;
const HEAD = 88;
const LABEL = 30;
const ROW = 56;
const MOST = 24;
const LARGE = 1500;
const ROWS = 6;
const skipped: ReadonlySet<string> = new Set(['stat', 'event', 'logError', 'issue']);
const important = ['app', 'machine'];
const go = (view: View) => () => openView(view, 'search');
const leave = (then: () => void) => () => {
  closeView();
  then();
};
const action = (
  icon: IconName,
  name: string,
  note: string,
  run: () => void,
  needs: Permission,
  words = '',
): Hit & { needs: Permission } => ({
  id: `action/${name}`,
  name,
  note,
  type: 'Action',
  lead: <Chip icon={icon} size={SIZE} />,
  words: `${note} ${words}`,
  run,
  needs,
});
const actions = [
  action('package', 'Install app', 'App catalog', go({ name: 'store' }), 'install', 'add store new'),
  action(
    'plus',
    'Add widget',
    'Current page',
    leave(() => {
      startEditing('add');
    }),
    'pages',
  ),
  action(
    'arrange',
    'Edit page',
    'Current page',
    leave(() => startEditing()),
    'pages',
    'customize move layout',
  ),
  action('update', 'View updates', 'Pending and installed', go({ name: 'updates' }), 'status', 'upgrade'),
  action('bell', 'View alerts', 'Open issues', go({ name: 'needs' }), 'status', 'needs attention problems'),
  action(
    'settings',
    'Open settings',
    'Name, units, colors',
    go({ name: 'settings' }),
    'access',
    'preferences currency celsius fahrenheit accent theme logos limits yaml export import',
  ),
  action('people', 'Manage users', 'Users and access', go({ name: 'access' }), 'access', 'permissions mcp rules'),
  action(
    'puzzle',
    'Manage plugins',
    'Connections and keys',
    go({ name: 'plugins' }),
    'plugins',
    'providers extensions integrations',
  ),
];

const rank = (hit: Hit, text: string) => {
  const name = hit.name.toLowerCase();
  if (name.startsWith(text)) return 0;
  if (name.split(/[\s-]+/).some((word) => word.startsWith(text))) return 1;
  if (name.includes(text)) return 2;
  return hit.words
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((word) => word.startsWith(text))
    ? 3
    : 9;
};
function hitOf(item: AnyItem): Hit {
  const kind = kindOf(item.kind);
  const state = kind?.state ? kind.fields[kind.state]?.states?.[String(item[kind.state])] : undefined;
  const bad = troubleOf(item) === 'down';
  const about = [item.about, item.model, item.chip, item.os].find(
    (word): word is string => typeof word === 'string' && word.length > 0,
  );
  const quiet = !state || state.tone === 'ok';
  return {
    id: `${item.kind}/${item.id}`,
    name: item.name,
    note: quiet ? (about ?? state?.label ?? kind?.name ?? '') : state.label,
    bad,
    type: kind?.name ?? '',
    lead: <ItemMark item={item} size={SIZE} />,
    words: `${about ?? ''} ${kind?.name ?? ''} ${item.category ?? ''} ${item.os ?? ''}`,
    run: go({ name: item.kind, id: item.id }),
  };
}

export default function Search() {
  const format = useFormat();
  const boards = useBoards();
  const cols = useUi((now) => now.cols);
  const me = useMe();
  const standing = useDoc('kinds');
  const kinds = useMemo(() => {
    const ready = (standing ?? [])
      .filter(({ id, state, count }) => state === 'ready' && count > 0 && count < LARGE && !skipped.has(id))
      .map(({ id }) => id);
    return [...important, ...ready.filter((id) => !important.includes(id))];
  }, [standing]);
  const items = useEvery(kinds);
  const [text, setText] = useState('');
  const [on, setOn] = useState(false);
  const [active, setActive] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const label = 'Search apps, machines and settings';
  const [first] = useState(recent);
  const may = (needs: Permission) => me?.can[needs] !== 'block';

  const hits = useMemo((): Hit[] => {
    const words = text.trim().toLowerCase();
    if (!words) {
      const known = new Map(items.map((item) => [`${item.kind}/${item.id}`, item]));
      const kept = first.flatMap((key) => known.get(key) ?? []);
      return (kept.length ? kept : items.filter((item) => item.kind === 'app').slice(0, ROWS - 1)).map(hitOf);
    }
    const pages = boards.map(
      (board): Hit => ({
        id: `page/${board.id}`,
        name: board.name,
        note: format.plural(shownOn(board, cols).length, 'widget'),
        type: 'Page',
        lead: <Chip icon={iconOf(board)} size={SIZE} />,
        words: 'page',
        run: leave(() => showPage(board.id)),
      }),
    );
    const own = actions.filter(({ needs }) => may(needs));
    const [verb, ...rest] = words.split(/\s+/);
    const about = rest.join(' ');
    const doing = about
      ? items.flatMap((item) =>
          item.name.toLowerCase().includes(about)
            ? actionsFor(item)
                .filter((offer) => may(offer.permission) && !offer.input && offer.name.toLowerCase().startsWith(verb!))
                .map(
                  (offer): Hit => ({
                    id: `do/${offer.id}/${item.kind}/${item.id}`,
                    name: `${offer.name} ${item.name}`,
                    note: offer.what ?? kindOf(item.kind)?.name ?? '',
                    type: 'Action',
                    lead: <ItemMark item={item} size={SIZE} />,
                    words: '',
                    run: go({ name: item.kind, id: item.id }),
                    act: <ActionAct action={offer} on={item} />,
                  }),
                )
            : [],
        )
      : [];
    const found = [...items.map(hitOf), ...pages, ...own]
      .map((hit, i) => ({ hit, i, at: rank(hit, words) }))
      .filter((one) => one.at < 9)
      .sort((a, b) => a.at - b.at || a.i - b.i)
      .map((one) => one.hit);
    return [...doing.slice(0, ROWS), ...found].slice(0, MOST);
  }, [text, items, boards, cols, me]);

  useLayoutEffect(() => field.current?.focus({ preventScroll: true }), []);
  useEffect(() => setActive(0), [text]);
  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  const plain = !text.trim();
  useLayoutEffect(() => {
    const sheet = list.current!.closest<HTMLElement>('.sheet')!;
    sheet.style.setProperty('--h', `${HEAD + (plain ? LABEL : 0) + ROW * Math.max(1, Math.min(ROWS, hits.length))}px`);
    return () => void sheet.style.removeProperty('--h');
  }, [hits.length, plain]);

  return (
    <div className="view search">
      <Dialog.Title className="unseen">Search</Dialog.Title>
      <header className="search-head">
        <Icon name="search" size={20} />
        <input
          ref={field}
          value={text}
          placeholder={label}
          aria-label={label}
          role="combobox"
          aria-expanded
          aria-controls="search-hits"
          aria-activedescendant={hits[active] ? `hit-${active}` : undefined}
          spellCheck={false}
          autoComplete="off"
          onFocus={() => setOn(true)}
          onBlur={() => setOn(false)}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            const way = { ArrowDown: 1, ArrowUp: -1 }[event.key];
            if (way && hits.length) {
              event.preventDefault();
              setActive((now) => (now + way + hits.length) % hits.length);
            } else if (event.key === 'Enter') hits[active]?.run();
          }}
        />
        <Button variant="ghost" size="sm" iconOnly aria-label="Close" onClick={closeView}>
          <Icon name="close" size={18} />
        </Button>
        <Written field={field} text={text || label} on={on} />
      </header>
      <div className="search-list">
        {plain && <h3 className="sub">{first.length ? 'Recent' : 'Apps'}</h3>}
        <ul ref={list} id="search-hits" className="hits" role="listbox" aria-label="Results">
          {hits.map((hit, i) => (
            <li
              key={hit.id}
              id={`hit-${i}`}
              role="option"
              aria-selected={i === active}
              onPointerMove={() => setActive(i)}
              onClick={hit.run}
            >
              {i === active && (
                <motion.span
                  className="hit-glide"
                  layoutId="hit"
                  transition={{ type: 'spring', visualDuration: 0.16, bounce: 0 }}
                />
              )}
              {hit.lead}
              <span className="text">
                <b className="cut">{hit.name}</b>
                <span className={`cut${hit.bad ? ' bad' : ''}`}>{hit.note}</span>
              </span>
              {hit.act ?? <span className="hint">{hit.type}</span>}
            </li>
          ))}
        </ul>
        {hits.length === 0 && <p className="none">No results for “{text}”</p>}
      </div>
    </div>
  );
}
