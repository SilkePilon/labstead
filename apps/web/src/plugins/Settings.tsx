import type { PluginEntry, PluginState } from '@labstead/protocol';
import { useState } from 'react';
import { useFormat } from '../format';
import { faultOf, run } from '../live/call';
import { saveSettings, useCall, useSettings } from '../live/hooks';
import { renew } from '../live/session';
import { boardsNow, useBoards, widgetsOf } from '../state/pages';
import { closeView, popView, ui, useUi } from '../state/ui';
import { Act, Go } from '../ui/act';
import { Card, pickTurn, type Options as Steps, Words, withOwn } from '../ui/card';
import { Big, FootAct, Under } from '../widgets/parts';
import { LinkCard } from './LinkCard';
import { Options } from './Options';
import { widgetsFrom } from './Shelf';
import { changePlugin, useLinks } from './use-plugins';
import { and } from './words';

const paces: Steps = [
  [0, 'Auto'],
  [15, '15s'],
  [60, '1m'],
  [300, '5m'],
];
const days: Steps = [
  [7, '7'],
  [30, '30'],
  [90, '90'],
  [365, '1y'],
];
const updateWays = ['auto', 'ask', 'off'] as const;
const updateNames = { auto: 'Automatic', ask: 'Ask first', off: 'Off' };
const secondsOf = (every: string) => {
  const [, number, unit] = /^(\d+)([smhd])$/.exec(every) ?? [];
  return Number(number ?? 0) * ({ s: 1, m: 60, h: 3600, d: 86_400 }[unit ?? 's'] ?? 1);
};
const shortPace = (seconds: number): [number, string] =>
  seconds >= 3600
    ? [Math.round(seconds / 3600), 'h']
    : seconds >= 120
      ? [Math.round(seconds / 60), 'min']
      : [seconds, 's'];

function useUse(plugin: PluginEntry) {
  const cols = useUi((now) => now.cols);
  useBoards();
  const own = new Set(widgetsFrom(plugin).map(({ id }) => id));
  const pages = boardsNow()
    .map((board) => ({ name: board.name, count: widgetsOf(board, cols).filter(({ kind }) => own.has(kind)).length }))
    .filter(({ count }) => count > 0);
  return {
    offered: own.size,
    count: pages.reduce((sum, { count }) => sum + count, 0),
    pages: pages.map(({ name }) => name),
  };
}

function Trust({ id, name }: { id: string; name?: string }) {
  const format = useFormat();
  const { data, again } = useCall('connections.trusted', { id });
  if (!data?.length) return null;
  return (
    <section className="trusted" aria-label="Trusted certificates">
      {data.map(({ kind, place, fingerprint, until }) => (
        <div key={place}>
          <span className="text">
            <b>
              {kind === 'ssh' ? 'SSH key' : 'Certificate'} of {place}
              {name ? `, ${name}` : ''}
            </b>
            <code>{fingerprint}</code>
            {until && <span>Valid until {format.text(Date.parse(until), { type: 'time' })}</span>}
          </span>
          <Act
            id={`forget ${id} ${place}`}
            label="Forget"
            done="Forgotten"
            sure
            start={() => run('connections.trust', { id, place, fingerprint: null }).then(again)}
          />
        </div>
      ))}
    </section>
  );
}

export function PluginSettings({
  plugin,
  state,
  onShelf,
  onFault,
}: {
  plugin: PluginEntry;
  state: PluginState;
  onShelf: () => void;
  onFault: (text: string) => void;
}) {
  const links = useLinks(plugin.id);
  const use = useUse(plugin);
  const { channels } = useSettings().alerts;
  const [adding, setAdding] = useState(false);
  const tune = (next: Partial<Pick<PluginState, 'refresh' | 'keep' | 'updates' | 'alerts'>>) =>
    changePlugin(plugin.id, next, () => run('plugins.settings', { id: plugin.id, ...next })).then(
      () => onFault(''),
      (error) => onFault(faultOf(error)),
    );
  const places = Object.values(plugin.connect?.fields ?? {}).some(({ type }) => type === 'address');
  const more = places && !plugin.needs ? () => setAdding(true) : undefined;
  const fastest = Math.min(...plugin.collectors.map(({ every }) => secondsOf(every)).filter(Boolean));
  const pace = state.refresh ?? 0;
  const [number, unit] = shortPace(pace || fastest);
  const paceOptions = withOwn(paces, pace, `${pace}s`);
  const years = state.keep % 365 === 0 ? state.keep / 365 : 0;
  const keepOptions = withOwn(days, state.keep, years ? `${years}y` : String(state.keep));
  const sends = channels.includes(plugin.id) || links.some(({ id }) => channels.includes(id));
  const send = (on: boolean) => {
    const own = new Set([plugin.id, ...links.map(({ id }) => id)]);
    const rest = channels.filter((channel) => !own.has(channel));
    saveSettings({ alerts: { channels: on ? [...rest, plugin.id] : rest } }).then(
      () => onFault(''),
      (error) => onFault(faultOf(error)),
    );
  };
  const reads = plugin.provides.length + plugin.details.length > 0;
  const remove = async () => {
    await run('plugins.remove', { id: plugin.id });
    if ((ui.get().open?.trail.length ?? 0) > 1) popView();
    else closeView();
    await renew();
  };
  return (
    <>
      <div className="set-board">
        {links.map((connection) => (
          <LinkCard
            key={connection.id}
            plugin={plugin}
            connection={connection}
            several={links.length > 1}
            onAdd={adding ? undefined : more}
          />
        ))}
        {(adding || !links.length) && (
          <LinkCard key="new" plugin={plugin} onClose={links.length ? () => setAdding(false) : undefined} />
        )}
        {Number.isFinite(fastest) && (
          <Card
            icon="sync"
            title="Refresh"
            onTurn={pickTurn(paceOptions, pace, (refresh) => void tune({ refresh: refresh || null }))}
          >
            <Big value={number} unit={unit} />
            <Under>Between two readings</Under>
            <Words
              label="Refresh"
              options={paceOptions}
              value={pace}
              onPick={(refresh) => void tune({ refresh: refresh || null })}
            />
          </Card>
        )}
        <Card icon="update" title="Updates">
          {plugin.from === 'labstead' ? (
            <>
              <Big value="With the site" size={24} />
              <Under>Version {plugin.version}</Under>
            </>
          ) : (
            <>
              <Big value={updateNames[state.updates]} size={24} />
              <Under>Version {plugin.version}</Under>
              <Words
                label="Updates"
                options={[
                  [0, 'Auto'],
                  [1, 'Ask'],
                  [2, 'Off'],
                ]}
                value={updateWays.indexOf(state.updates)}
                onPick={(i) => void tune({ updates: updateWays[i]! })}
              />
            </>
          )}
        </Card>
        {use.offered > 0 && (
          <Card
            icon="apps"
            title="Widgets"
            area={plugin.alerts.length ? 'wide' : 'broad'}
            aside={`${use.offered} available`}
          >
            <Big value={use.count} unit="in use" />
            <Under>{use.pages.length ? `On ${and.format(use.pages)}` : 'Not on a page'}</Under>
            <FootAct>
              <Go label="Add widget" run={onShelf} />
            </FootAct>
          </Card>
        )}
        {reads && (
          <Card
            icon="database"
            title="History"
            onTurn={pickTurn(keepOptions, state.keep, (keep) => void tune({ keep }))}
          >
            <Big value={years || state.keep} unit={years === 1 ? 'year' : years ? 'years' : 'days'} />
            <Under>Older values are deleted</Under>
            <Words label="History" options={keepOptions} value={state.keep} onPick={(keep) => void tune({ keep })} />
          </Card>
        )}
        {plugin.alerts.length > 0 && (
          <Card icon="bell" title="Alerts">
            <Big value={state.alerts ? 'On' : 'Off'} />
            <Under>{plugin.alerts.length === 1 ? '1 alert' : `${plugin.alerts.length} alerts`}</Under>
            <Words
              label="Alerts"
              options={[
                [1, 'On'],
                [0, 'Off'],
              ]}
              value={state.alerts ? 1 : 0}
              onPick={(on) => void tune({ alerts: Boolean(on) })}
            />
          </Card>
        )}
        {plugin.notifies && (
          <Card icon="bell" title="Alerts">
            <Big value={sends ? 'On' : 'Off'} />
            <Under>{sends ? 'Sent to this channel' : 'Not sent to this channel'}</Under>
            <Words
              label="Send alerts"
              options={[
                [1, 'On'],
                [0, 'Off'],
              ]}
              value={sends ? 1 : 0}
              onPick={(on) => send(Boolean(on))}
            />
          </Card>
        )}
        {plugin.from !== 'labstead' && (
          <Card icon="trash" title="Remove">
            <Big value={plugin.from === 'own' ? 'Custom' : 'Community'} size={24} />
            <Under>Connections are deleted too</Under>
            <FootAct>
              <Act id={`remove ${plugin.id}`} label="Remove plugin" done="Removed" sure start={remove} />
            </FootAct>
          </Card>
        )}
      </div>
      <Options plugin={plugin} state={state} onFault={onFault} />
      {links.map(({ id, name }) => (
        <Trust key={id} id={id} name={links.length > 1 ? name : undefined} />
      ))}
    </>
  );
}
