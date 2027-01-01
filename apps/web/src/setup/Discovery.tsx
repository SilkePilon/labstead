import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Inside } from '../board/Inside';
import { pack } from '../board/pack';
import { Working } from '../dither/busy';
import { still } from '../dither/engine';
import { useFormat } from '../format';
import { run } from '../live/call';
import { useDoc, useItem, useItems } from '../live/hooks';
import { addressField } from '../plugins/target';
import { useCatalog } from '../plugins/use-plugins';
import type { Placed } from '../state/boards';
import { useOffers } from '../state/pages';
import { useUi } from '../state/ui';
import { Act } from '../ui/act';
import { Icon } from '../ui/icon';
import { AppMark, MachineLogo } from '../ui/logo';
import { isOffered } from '../widgets/offer';
import { Big, Face, Foot, Under } from '../widgets/parts';
import { AddPlugin } from './AddPlugin';
import { Choose, optionOf } from './Choose';
import { Tile } from './Tile';
import { trip } from './trip';

const WIDEST = 6;
const SETTLED = 300;
const APPS_WAIT = 240;
const APPS_TAKE = 900;
const appPace = (count: number) => Math.min(60, APPS_TAKE / Math.max(1, count));
const MOST_MACHINES = 18;
const FEW = 5;
const small = (kind: string, source?: string): Placed => ({ id: `seen-${source ?? kind}`, kind, size: '1x1', source });

function useArriving(count: number, every: number, wait = 0) {
  const seen = trip.use((now) => now.appsSeen);
  const [shown, setShown] = useState(seen || still() ? count : 0);
  useEffect(() => {
    if (shown >= count) {
      if (shown > count) setShown(count);
      return;
    }
    if (still()) return setShown(count);
    const timer = setTimeout(() => setShown((n) => Math.min(count, n + 1)), shown ? every : every + wait);
    return () => clearTimeout(timer);
  }, [shown, count]);
  return Math.min(shown, count);
}
export function useLab() {
  const { items: machines, state: some } = useItems('machine');
  const { items: apps, state: more } = useItems('app');
  const discovery = useDoc('discovery');
  const devices = discovery?.found.filter(({ where, state }) => where === 'network' && state !== 'ignored') ?? [];
  const empty = !machines.length && !apps.length;
  const looking = empty && (!discovery || discovery.busy || discovery.at === null || [some, more].includes('loading'));
  return { machines, apps, devices, discovery, looking };
}

function Apps({ across, seen }: { across: number; seen: number }) {
  const { apps } = useLab();
  const spots = Math.min(apps.length, across * 5 - (apps.length > across * 5 ? 1 : 0));
  const rest = seen - spots;
  return (
    <Face icon="apps" title="Apps" aside={seen || undefined}>
      <div className="launcher lab-apps" style={{ gridTemplateColumns: `repeat(${across}, minmax(0, 1fr))` }}>
        {apps.slice(0, spots).map((app, i) => (
          <span key={app.id}>{i < seen && <AppMark name={app.logo} label={app.name} />}</span>
        ))}
        {rest > 0 && (
          <span>
            <span className="app-card rest">+{rest}</span>
          </span>
        )}
      </div>
    </Face>
  );
}

function Machine({ id }: { id: string }) {
  const { item } = useItem('machine', id);
  const format = useFormat();
  if (!item) return null;
  const size = item.memorySize ? `${format.memory(item.memorySize)} memory` : undefined;
  return (
    <Face icon={<MachineLogo machine={item} size={15} />} title={item.name}>
      <Big
        value={item.threads ?? 'Found'}
        unit={item.threads ? 'threads' : undefined}
        size={item.threads ? undefined : 24}
      />
      <Under>{[item.os, item.osVersion].filter(Boolean).join(' ') || size || 'Connected'}</Under>
      {size && item.os && <Foot left={size} />}
    </Face>
  );
}

function Network() {
  const { discovery, devices } = useLab();
  const { state = 'never', done = null, range } = discovery?.network ?? {};
  if (state === 'busy')
    return (
      <span className="lab-search" role="status">
        <span className="lit-icon">
          <Working />
          <Icon name="network" size={15} />
        </span>
        Searching {range ?? 'the network'}… {done === null ? '' : `${Math.round(done * 100)}%`}
      </span>
    );
  return (
    <>
      {state === 'done' && (
        <span role="status">
          {devices.length ? `${devices.length} found on the network` : 'Nothing else found on the network'}
        </span>
      )}
      <Act
        id="search-network"
        label={state === 'done' ? 'Search again' : 'Search network'}
        done="Started"
        start={() => run('discovery.scan', { network: true })}
      />
    </>
  );
}

function Adding() {
  const catalog = useCatalog();
  const ways = useMemo(
    () =>
      catalog
        .filter(
          (plugin) => plugin.connect && addressField(plugin) && plugin.provides.includes('machine') && !plugin.needs,
        )
        .sort((a, b) => Number(b.connect?.via === 'ssh') - Number(a.connect?.via === 'ssh')),
    [catalog],
  );
  const [picked, setPicked] = useState<string | undefined>(() => ways[0]?.id);
  const now = ways.find(({ id }) => id === picked);
  if (!now) return null;
  return (
    <Choose reveal label="Connect with" options={ways.map(optionOf)} value={now.id} onPick={setPicked}>
      <AddPlugin plugin={now} />
    </Choose>
  );
}

export function Discovery() {
  const { machines, apps, devices, looking } = useLab();
  const unread = new Set(machines.filter(({ cpu }) => cpu == null).map(({ id }) => id));
  const cols = Math.min(
    WIDEST,
    useUi((now) => now.cols),
  );
  const offers = useOffers();
  const [adding, setAdding] = useState(false);
  const list = useMemo(
    () => [
      ...(apps.length ? [{ id: 'seen-apps', kind: 'apps', size: '2x2' } as Placed] : []),
      ...machines.slice(0, MOST_MACHINES).map(({ id }) => small('machine', id)),
      ...(isOffered('internet') && (apps.length || machines.length) ? [small('internet')] : []),
    ],
    [machines.map(({ id }) => id).join(), apps.length > 0, offers],
  );
  const seenApps = useArriving(apps.length, appPace(apps.length), APPS_WAIT);
  const done = trip.use((now) => now.appsSeen) || !list.length;
  const complete = list.length > 0 && seenApps >= apps.length;
  useEffect(() => {
    if (!complete) return;
    const timer = setTimeout(() => trip.set({ appsSeen: true }), still() ? 0 : SETTLED);
    return () => clearTimeout(timer);
  }, [complete]);
  const across = Math.min(cols, Math.max(2, list.length <= FEW ? 4 : list.length + 1));
  const { slots } = useMemo(() => pack(list, across), [list, across]);
  return (
    <div className="lab" style={{ width: cols > 2 ? cols * 161 - 10 : undefined }}>
      {looking && (
        <div className="scan-one">
          <div className="scan-card">
            <Tile size={104} busy soft />
          </div>
        </div>
      )}
      {list.length > 0 && (
        <div
          className="lab-cards"
          style={{
            gridTemplateColumns: `repeat(${across}, minmax(0, ${cols > 2 ? '151px' : '1fr'}))`,
            justifyContent: 'center',
          }}
        >
          {list.map((widget) => {
            const slot = slots.get(widget.id)!;
            const place: CSSProperties = {
              gridColumn: `${slot.x + 1} / span ${slot.w}`,
              gridRow: `${slot.y + 1} / span ${slot.h}`,
            };
            return (
              <div key={widget.id} className="tile still" style={place}>
                <div className="skin" />
                <div className="inside" inert>
                  {widget.kind === 'apps' ? (
                    <Apps across={cols === 2 ? 6 : 5} seen={seenApps} />
                  ) : widget.kind === 'machine' && unread.has(widget.source!) ? (
                    <Machine id={widget.source!} />
                  ) : (
                    <Inside widget={widget} />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {devices.length > 0 && (
        <ul className="lab-found">
          {devices.slice(0, 12).map(({ id, name, logo, address }) => (
            <li key={id} className="card">
              <AppMark name={logo} label={name} size={32} />
              <span className="text">
                <b className="cut">{name}</b>
                <span className="cut">{address?.replace(/^\w+:\/\//, '')}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="lab-more" data-seen={done || undefined} inert={!done}>
        <Network />
        <button type="button" className="act" aria-expanded={adding} onClick={() => setAdding(!adding)}>
          {adding ? 'Close' : 'Add machine'}
        </button>
      </div>
      {adding && <Adding />}
    </div>
  );
}
