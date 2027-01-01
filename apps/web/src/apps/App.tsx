import { useEffect, useState } from 'react';
import { Button } from '../components/arc/button/button';
import { useFormat, useMinute } from '../format';
import { useItem, useItems, useMay, useMe, useTasks } from '../live/hooks';
import { type AnyItem, actionsFor, can, type ItemOf, isPlain } from '../live/kinds';
import { ActionButton } from '../open/ask';
import { Frame } from '../open/Sheet';
import { keepPlace, pushView, type View } from '../state/ui';
import { ActionAct } from '../ui/act';
import { Fold } from '../ui/fold';
import { Icon } from '../ui/icon';
import { Light, useGlow } from '../ui/light';
import { ItemMark } from '../ui/mark';
import { More, MoreAction, MoreItem, MoreRule } from '../ui/more';
import { Find, Tabs } from '../ui/tabs';
import { AppChanges } from './Changes';
import { LogMenu } from './LogMenu';
import { Logs } from './Logs';
import { Overview } from './Overview';
import { AppSettings } from './settings/Board';
import { hasPending, Pending } from './settings/Pending';
import { useSetup } from './settings/state';
import { useLogs } from './use-logs';
import { useRows } from './use-rows';

type App = ItemOf<'app'>;
const usual = (app: App) => (app.state === 'stopped' ? ['start', 'restart'] : ['restart', 'start']);
const fromBelow = (_: number, v: number) => 0.12 + 0.42 * v;

export default function AppWindow({ id, tab }: View) {
  const { item: app, state } = useItem('app', id);
  if (!app)
    return (
      <Frame lead={<Icon name="package" size={18} />} title="App">
        <p className="none">{state === 'loading' ? 'Loading…' : 'App not found'}</p>
      </Frame>
    );
  return <Found app={app} first={tab} />;
}

const doing: Record<string, string> = { stop: 'Stopping…', start: 'Starting…', restart: 'Restarting…' };
const wordOf = (action = '') => doing[action.split('.').at(-1)!];
function useNote(app: App) {
  const format = useFormat();
  useMinute();
  const busy = useTasks().find(
    ({ state, kind, action, on }) =>
      state === 'busy' && kind === 'action' && on?.kind === 'app' && on.id === app.id && wordOf(action),
  );
  if (busy) return wordOf(busy.action);
  const since = app.since === undefined ? '' : ` since ${format.since(app.since)}`;
  if (app.state === 'down') return <span className="bad">Down{since}</span>;
  if (app.state === 'stopped') return `Stopped${since}`;
  return app.state === 'starting' ? 'Starting…' : 'Running';
}

function Found({ app, first }: { app: App; first?: string }) {
  const me = useMe();
  const parts = useItems('part').items.filter((part) => part.app === app.id);
  const logs = useMay('logs') && (can(app, 'logs') || parts.some((part) => can(part, 'logs')));
  const terminal = me?.can.shell === 'allow' && (can(app, 'terminal') || parts.some((part) => can(part, 'terminal')));
  const settings = can(app, 'setup');
  const change = useMay('change');
  const tabs = [
    { value: 'overview', label: 'Overview' },
    ...(logs ? [{ value: 'logs', label: 'Logs' }] : []),
    { value: 'changes', label: 'Changes' },
    ...(settings ? [{ value: 'settings', label: 'Settings' }] : []),
  ];
  const [wanted, setTab] = useState(first ?? 'overview');
  const tab = tabs.some(({ value }) => value === wanted) ? wanted : 'overview';
  const [live, setLive] = useState(true);
  const look = useGlow(fromBelow);
  const log = useLogs('app', app.id, live, tab === 'logs');
  const view = useRows(log.lines);
  const setup = useSetup(app.id, settings && tab === 'settings');
  useEffect(() => keepPlace({ tab: tab === 'overview' ? undefined : tab }));
  const item = app as unknown as AnyItem;
  const isUp = app.state === 'running' && parts.every(({ state }) => state === 'running');
  const actions = actionsFor(item).filter(
    ({ id, permission }) =>
      me?.can[permission] !== 'block' && !(id === 'start' && isUp) && !(id === 'stop' && app.state === 'stopped'),
  );
  const main = usual(app).flatMap((id) => actions.find((action) => action.id === id) ?? [])[0];
  const rest = actions.filter((action) => action !== main && isPlain(action));
  const link = app.link && /^https?:\/\//i.test(app.link) ? app.link : undefined;
  const file = change && settings;
  const note = useNote(app);
  const buttons = (
    <>
      {main &&
        (main.confirm ? (
          <ActionButton key={main.id} action={main} item={item} />
        ) : (
          <ActionAct key={main.id} action={main} on={app} />
        ))}
      {link && (
        <Button size="sm" variant="secondary" onClick={() => window.open(link, '_blank', 'noopener')}>
          <Icon name="out" /> Open
        </Button>
      )}
      {(terminal || file || rest.length > 0) && (
        <More>
          {terminal && (
            <MoreItem
              icon="terminal"
              label="Open terminal"
              run={() => pushView({ name: 'terminal', id: `app/${app.id}` })}
            />
          )}
          {file && <MoreItem icon="fileedit" label="Edit files" run={() => pushView({ name: 'files', id: app.id })} />}
          {(terminal || file) && rest.length > 0 && <MoreRule />}
          {rest.map((action) => (
            <MoreAction key={action.id} action={action} on={app} />
          ))}
        </More>
      )}
    </>
  );
  return (
    <Frame
      lead={<ItemMark item={app} size={42} />}
      title={app.name}
      note={note}
      actions={buttons}
      loading={tab === 'settings' && !setup.view && setup.state === 'loading'}
      className={tab === 'logs' ? 'logs-body' : ''}
      bar={
        <>
          <Tabs label="Section" options={tabs} value={tab} onValueChange={setTab} />
          {tab === 'logs' && (
            <>
              <Find label="Search logs" value={view.find} onValueChange={view.setFind} note={view.count} />
              <LogMenu lines={log.lines} filter={view.filter} onFilter={view.setFilter} />
              <button type="button" className="follow" aria-pressed={live} onClick={() => setLive(!live)}>
                <Light on={live} look={look} />
                <Icon name={live ? 'pause' : 'play'} size={14} weight={2} />
                <span>{live ? 'Live' : 'Paused'}</span>
              </button>
            </>
          )}
        </>
      }
      fold={
        <Fold open={tab === 'settings' && hasPending(setup)}>
          <Pending app={app} setup={setup} />
        </Fold>
      }
    >
      {tab === 'overview' && <Overview app={app} />}
      {tab === 'logs' && <Logs log={log} view={view} />}
      {tab === 'changes' && <AppChanges app={app} />}
      {tab === 'settings' && <AppSettings app={app} setup={setup} />}
    </Frame>
  );
}
