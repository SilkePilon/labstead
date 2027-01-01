import { memo, useDeferredValue, useMemo, useState } from 'react';
import { Button } from '../components/arc/button/button';
import { type Format, useFormat, useMinute } from '../format';
import { useItems, useMay, useMe } from '../live/hooks';
import { type AnyItem, actionsFor, type ItemOf, isPlain, type Offer } from '../live/kinds';
import { Frame } from '../open/Sheet';
import { pushView } from '../state/ui';
import { Fold } from '../ui/fold';
import { Icon } from '../ui/icon';
import { LitIcon } from '../ui/lit';
import { ItemMark } from '../ui/mark';
import { Find, Tabs } from '../ui/tabs';
import { type AppFilter, FilterMenu, filtersOn, passes } from './FilterMenu';
import { Several } from './Several';

type App = ItemOf<'app'>;
const ALL = 'all';
const noteOf = (app: App, format: Format) => {
  const since = app.since === undefined ? '' : ` since ${format.since(app.since)}`;
  return app.state === 'down'
    ? `Down${since}`
    : app.state === 'stopped'
      ? `Stopped${since}`
      : app.state === 'starting'
        ? 'Starting…'
        : (app.about ?? app.version ?? 'Running');
};

const Tile = memo(function Tile({
  app,
  note,
  picked,
  onPick,
}: {
  app: App;
  note: string;
  picked: boolean | null;
  onPick: (id: string) => void;
}) {
  return (
    <li>
      <button
        type="button"
        className="item"
        aria-pressed={picked ?? undefined}
        onClick={() => (picked === null ? pushView({ name: 'app', id: app.id }) : onPick(app.id))}
      >
        <span className="lead">
          <ItemMark item={app} size={42} />
        </span>
        <span className="text">
          <b className="cut">{app.name}</b>
          <span className={`cut${app.state === 'down' ? ' bad' : ''}`}>{note}</span>
        </span>
        {picked !== null && (
          <span className="pick-sign" data-on={picked || undefined}>
            <LitIcon icon="check" on={picked} />
          </span>
        )}
      </button>
    </li>
  );
});

const shared = (apps: App[], allowed: (action: Offer) => boolean): Offer[] => {
  const found = new Map<string, Offer>();
  for (const app of apps)
    for (const action of actionsFor(app as unknown as AnyItem))
      if (!found.has(action.id) && allowed(action) && isPlain(action)) found.set(action.id, action);
  return [...found.values()];
};

export default function AppList() {
  const format = useFormat();
  useMinute();
  const me = useMe();
  const { items, state } = useItems('app');
  const install = useMay('install');
  const [find, setFind] = useState('');
  const words = useDeferredValue(find.trim().toLowerCase());
  const [only, setOnly] = useState(ALL);
  const [filter, setFilter] = useState<AppFilter>({});
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const apps = useMemo(() => [...items].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })), [items]);
  const groups = useMemo(() => [...new Set(apps.flatMap((app) => app.category ?? []))].sort(), [apps]);
  const list = useMemo(
    () =>
      apps.filter(
        (app) =>
          (only === ALL || app.category === only) &&
          passes(app, filter) &&
          (!words ||
            `${app.name} ${app.about ?? ''} ${app.category ?? ''} ${app.space ?? ''}`.toLowerCase().includes(words)),
      ),
    [apps, only, filter, words],
  );
  const chosen = useMemo(() => apps.filter(({ id }) => picked?.has(id)), [apps, picked]);
  const actions = useMemo(
    () => shared(picked ? chosen : apps, (action) => me?.can[action.permission] !== 'block'),
    [chosen, picked === null, me, picked === null ? apps.length : 0],
  );
  const pick = useMemo(
    () => (id: string) =>
      setPicked((now) => {
        const next = new Set(now);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    [],
  );
  const every = list.length > 0 && list.every(({ id }) => picked?.has(id));
  const narrowed = Boolean(words) || only !== ALL || filtersOn(filter) > 0;
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="apps" size={18} />}
      title="Apps"
      note={
        picked
          ? picked.size
            ? `${picked.size} selected`
            : 'Select apps'
          : narrowed && list.length
            ? `${list.length} of ${apps.length}`
            : undefined
      }
      actions={
        <>
          {picked && (
            <Button
              size="sm"
              variant="ghost"
              disabled={!list.length}
              onClick={() => setPicked(every ? new Set() : new Set(list.map(({ id }) => id)))}
            >
              {every ? 'Select none' : 'Select all'}
            </Button>
          )}
          {(actions.length > 0 || picked) && (
            <Button
              size="sm"
              variant="secondary"
              aria-pressed={picked !== null}
              onClick={() => setPicked(picked ? null : new Set())}
            >
              {picked ? 'Done' : 'Select'}
            </Button>
          )}
          {install && !picked && (
            <Button size="sm" variant="secondary" onClick={() => pushView({ name: 'store' })}>
              <Icon name="plus" /> Install app
            </Button>
          )}
        </>
      }
      bar={
        <>
          {groups.length > 1 && (
            <Tabs
              label="Group"
              options={[{ value: ALL, label: 'All' }, ...groups.map((group) => ({ value: group, label: group }))]}
              value={only}
              onValueChange={setOnly}
            />
          )}
          <Find label="Search apps" value={find} onValueChange={setFind} />
          <FilterMenu apps={apps} filter={filter} onFilter={setFilter} />
        </>
      }
      fold={
        <Fold open={Boolean(picked?.size)}>
          <Several apps={chosen} actions={actions} />
        </Fold>
      }
    >
      <ul className="app-grid long">
        {list.map((app) => (
          <Tile
            key={app.id}
            app={app}
            note={noteOf(app, format)}
            picked={picked ? picked.has(app.id) : null}
            onPick={pick}
          />
        ))}
      </ul>
      {!list.length && state !== 'loading' && (
        <p className="none">
          {words ? `No results for “${find.trim()}”` : narrowed ? 'No apps with this filter' : 'No apps found'}
        </p>
      )}
    </Frame>
  );
}
