import { useEffect, useMemo, useState } from 'react';
import { LogMenu } from '../apps/LogMenu';
import { Logs } from '../apps/Logs';
import { useLogs } from '../apps/use-logs';
import { useRows } from '../apps/use-rows';
import { Button } from '../components/arc/button/button';
import { Area, Meter } from '../dither/charts';
import { useFormat, useMinute } from '../format';
import { useAction } from '../live/action';
import { faultOf, run } from '../live/call';
import { useItem, useItems, useList, useMay } from '../live/hooks';
import { type AnyItem, can, type Offer } from '../live/kinds';
import { byName, type Machine, share } from '../live/lab';
import { periods, useSeries } from '../live/series';
import { keepPlace, pushView, type View } from '../state/ui';
import { Go, Task, Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { Light, Switch, useGlow } from '../ui/light';
import { Logo } from '../ui/logo';
import { ItemMark } from '../ui/mark';
import { More, MoreAction, MoreItem, MoreRule } from '../ui/more';
import { Find, Tabs } from '../ui/tabs';
import { AMBER, machineWords, useById, useOffers } from '../widgets/machines/lib';
import { useImpact } from '../widgets/machines/use-failover';
import { DiskRow } from '../widgets/storage/disk-row';
import { useDisks } from '../widgets/storage/use-disks';
import { ActionButton, Ask } from './ask';
import { Axis, valueAt } from './period';
import { Frame } from './Sheet';

const MOST_APPS = 24;
const HOT = 85;
const fromBelow = (_: number, v: number) => 0.06 + 0.62 * v * v;
const open = { scheduled: 'Planned', review: 'Review required', ready: 'Ready to install' } as Record<string, string>;

export default function MachineView({ id, tab }: View) {
  const { item, state } = useItem('machine', id);
  if (!item)
    return (
      <Frame loading={state === 'loading'} lead={<Icon name="server" size={18} />} title="Machine">
        <p className="none">{state === 'loading' ? 'Loading…' : 'Machine not found'}</p>
      </Frame>
    );
  return <Found key={item.id} machine={item} first={tab} />;
}

function useNote(machine: Machine) {
  const format = useFormat();
  useMinute();
  const since = machine.since === undefined ? '' : ` since ${format.since(machine.since)}`;
  if (machine.state === 'offline') return <span className="bad">Offline{since}</span>;
  if (machine.state === 'stopped') return `Stopped${since}`;
  if (machine.state === 'starting') return 'Starting…';
  if (machine.rebootAt !== undefined && machine.rebootAt > Date.now())
    return `Reboot planned for ${format.since(machine.rebootAt)}`;
  if (machine.rebootNeeded) return `Reboot required${machine.rebootReason ? `, ${machine.rebootReason}` : ''}`;
  return machine.bootedAt === undefined ? 'Online' : `Online for ${format.lasted(Date.now() - machine.bootedAt)}`;
}

function MuteSwitch({ machine }: { machine: Machine }) {
  const name = `machine/${machine.id}`;
  const mutes = useList('mutes');
  const muted = mutes.some((mute) => mute.id === name);
  const [fault, setFault] = useState('');
  const turn = (on: boolean) =>
    run('alerts.mute', { id: name, until: on ? 0 : null }).then(
      () => setFault(''),
      (error) => setFault(faultOf(error)),
    );
  return (
    <label className="line compact" title={fault || undefined}>
      <Switch checked={muted} onCheckedChange={turn} aria-label="Mute alerts" />
      <b>Mute alerts</b>
    </label>
  );
}
function PlaceSwitch({ machine, pause, allow }: { machine: Machine; pause: Offer; allow: Offer }) {
  const on = machine.takesApps !== false;
  const work = useAction(on ? pause.id : allow.id, machine);
  const busy = work.phase === 'asking' || work.phase === 'busy';
  return (
    <label className="line compact" title={work.fault}>
      <Switch checked={busy ? !on : on} disabled={busy} onCheckedChange={work.run} aria-label="Allow scheduling" />
      <b>Allow scheduling</b>
    </label>
  );
}

function Figure({ machine }: { machine: Machine }) {
  const format = useFormat();
  const [hover, setHover] = useState<number | null>(null);
  const { values, from, to } = useSeries('machine', machine.id, 'cpu', 'day');
  const shown = hover === null ? (machine.state === 'online' ? machine.cpu : undefined) : valueAt(values, hover);
  const chip = (machine.chip ?? machine.model)?.replace(/ \(.*/, '');
  const facts = [chip, machine.arch, machine.threads && format.plural(machine.threads, 'thread')];
  return (
    <>
      <div className="figure">
        <p className="big tab">
          {shown === undefined || shown === null ? '–' : shown.toFixed(1)}
          <small>% CPU</small>
        </p>
        <p className="figure-line">
          {hover === null ? facts.filter(Boolean).join(', ') : format.at(from + (to - from) * hover, periods.day)}
        </p>
      </div>
      {(machine.cpu !== undefined || values.some((value) => value !== null)) && (
        <>
          <Area
            values={values}
            top={Math.max(20, ...values.map((value) => value ?? 0)) * 1.12}
            hover={hover}
            onHover={setHover}
            className="chart short"
          />
          <Axis period="day" from={from} to={to} />
        </>
      )}
    </>
  );
}

function Gauges({ machine }: { machine: Machine }) {
  const format = useFormat();
  const on = machine.state === 'online';
  const { memoryUsed, memorySize, diskUsed, diskSize, temperature } = machine;
  const memory = on ? share(memoryUsed, memorySize) : undefined;
  const disk = share(diskUsed, diskSize);
  const gauges = [
    memorySize && {
      name: 'Memory',
      text: memory === undefined ? format.memory(memorySize) : `${Math.round(memory)}% of ${format.memory(memorySize)}`,
      value: memory ?? 0,
      segments: 12,
    },
    diskSize && {
      name: 'Disk',
      text: disk === undefined ? format.bytes(diskSize) : `${Math.round(disk)}% of ${format.bytes(diskSize)}`,
      value: disk ?? 0,
      segments: 0,
    },
    on &&
      temperature !== undefined && {
        name: 'Temperature',
        text: format.temperature(temperature),
        value: (temperature / HOT) * 100,
        segments: 0,
      },
  ].filter((gauge) => gauge !== 0 && gauge !== undefined && gauge !== false);
  if (!gauges.length) return null;
  return (
    <div className="trio meters">
      {gauges.map(({ name, text, value, segments }) => (
        <span key={name} className="mini">
          <span>
            {name} <b className="tab">{text}</b>
          </span>
          <Meter value={value / 100} segments={segments} tone={value >= 90 ? AMBER : undefined} />
        </span>
      ))}
    </div>
  );
}

function Pill({ item }: { item: Parameters<typeof ItemMark>[0]['item'] & { state?: string } }) {
  const off = item.state === 'stopped' || item.state === 'offline';
  return (
    <li>
      <button
        type="button"
        className={`pill${off ? ' pill-off' : ''}`}
        onClick={() => pushView({ name: item.kind, id: item.id })}
      >
        {item.kind === 'app' ? (
          <Logo name={item.logo} label={item.name} size={18} />
        ) : (
          <Icon name={(item as unknown as Machine).type === 'container' ? 'box' : 'layers'} size={15} />
        )}{' '}
        {item.name}
        {item.state && !['running', 'online'].includes(item.state) && (
          <span className={item.state === 'down' || item.state === 'offline' ? 'bad' : 'quiet'}>
            {item.state === 'down' ? 'Down' : (machineWords[item.state as 'offline'] ?? item.state)}
          </span>
        )}
      </button>
    </li>
  );
}
function Apps({ machine }: { machine: Machine }) {
  const { items: parts } = useItems('part');
  const apps = useById('app');
  const [all, setAll] = useState(false);
  const list = useMemo(() => {
    const ids = new Set(parts.filter((part) => part.machine === machine.id).flatMap(({ app }) => app ?? []));
    for (const app of apps.values())
      if (app.machine === machine.id || app.machines?.includes(machine.id)) ids.add(app.id);
    return [...ids].flatMap((id) => apps.get(id) ?? []).sort(byName);
  }, [parts, apps, machine.id]);
  if (!list.length) return null;
  const shown = all || list.length <= MOST_APPS + 1 ? list : list.slice(0, MOST_APPS);
  return (
    <>
      <h3 className="sub">Apps on this machine</h3>
      <ul className="running">
        {shown.map((app) => (
          <Pill key={app.id} item={app} />
        ))}
        {shown.length < list.length && (
          <li>
            <button type="button" className="pill" onClick={() => setAll(true)}>
              {list.length - shown.length} more
            </button>
          </li>
        )}
      </ul>
    </>
  );
}
function Guests({ machine }: { machine: Machine }) {
  const guests = useItems('machine')
    .items.filter((one) => one.host === machine.id)
    .sort(byName);
  if (!guests.length) return null;
  return (
    <>
      <h3 className="sub">Machines on this machine</h3>
      <ul className="running">
        {guests.map((guest) => (
          <Pill key={guest.id} item={guest} />
        ))}
      </ul>
    </>
  );
}
function Updates({ machine }: { machine: Machine }) {
  const format = useFormat();
  const updates = useItems('update').items.filter(
    (one) =>
      one.type !== 'app' &&
      one.type !== 'chart' &&
      !['installed', 'skipped', 'rolledBack'].includes(one.state) &&
      (one.machine === machine.id || one.machines?.includes(machine.id)),
  );
  if (!updates.length) return null;
  return (
    <>
      <h3 className="sub">Updates</h3>
      <Tasks open className="slim">
        {updates.map((one) => {
          const go = () => pushView({ name: 'update', id: one.id });
          const count = one.packages?.length;
          const facts = [
            count ? format.plural(count, 'package') : `${one.installed} to ${one.available}`,
            one.fixes ? format.plural(one.fixes, 'security fix').replace('fixs', 'fixes') : '',
            one.needs?.includes('reboot') ? 'reboot required' : '',
          ];
          return (
            <Task
              key={one.id}
              go={go}
              lead={<ItemMark item={one} size={30} calm />}
              title={one.name}
              note={facts.filter(Boolean).join(', ')}
              tone={one.state === 'failed' ? 'bad' : undefined}
              side={one.state === 'installing' ? 'Installing…' : one.state === 'failed' ? 'Failed' : open[one.state]}
              act={<Go label="Review" run={go} />}
            />
          );
        })}
      </Tasks>
    </>
  );
}
function Storage({ machine }: { machine: Machine }) {
  const format = useFormat();
  const pools = useItems('pool').items.filter((pool) => pool.machine === machine.id);
  const disks = useDisks().all.filter(({ disk }) => disk.machine === machine.id);
  if (!pools.length && disks.length < 2) return null;
  const words = { healthy: 'Healthy', rebuilding: 'Rebuilding', degraded: 'Degraded', failed: 'Failed' } as const;
  return (
    <>
      <h3 className="sub">Storage</h3>
      <Tasks open className="slim">
        {pools.map((pool) => (
          <Task
            key={pool.id}
            go={() => pushView({ name: 'pool', id: pool.id })}
            lead={<ItemMark item={pool} size={30} />}
            title={pool.name}
            tone={pool.state === 'failed' || pool.state === 'degraded' ? 'bad' : undefined}
            note={[pool.problem ?? words[pool.state], pool.layout].filter(Boolean).join(', ')}
            side={
              <span className="going">
                <Meter value={pool.used / pool.size} rows={3} />
                <span>
                  {format.bytes(pool.used)} of {format.bytes(pool.size)}
                </span>
              </span>
            }
          />
        ))}
        {disks.map((one) => (
          <DiskRow
            key={one.disk.id}
            one={{ ...one, name: one.disk.name, detail: one.disk.model, machine: undefined }}
            full
            size={30}
            go={() => pushView({ name: 'disk', id: one.disk.id })}
          />
        ))}
      </Tasks>
    </>
  );
}
function Details({ machine }: { machine: Machine }) {
  const format = useFormat();
  const machines = useById('machine');
  const host = machines.get(machine.host ?? '');
  const on = machine.state === 'online';
  const rows: [string, React.ReactNode][] = [
    [
      'Runs on',
      host && (
        <button type="button" className="link" onClick={() => pushView({ name: 'machine', id: host.id })}>
          {host.name}
        </button>
      ),
    ],
    ['Model', machine.chip ? machine.model : undefined],
    ['System', machine.os && [machine.os, machine.osVersion].filter(Boolean).join(' ')],
    ['Kernel', machine.kernel],
    ['Role', machine.role],
    ['IP address', machine.ips?.slice(0, 2).join(', ')],
    ['Power', on && machine.power !== undefined ? format.power(machine.power) : undefined],
    ['Load', on && machine.load !== undefined ? machine.load.toFixed(2) : undefined],
    [
      'Swap',
      on && machine.swapSize
        ? `${format.memory(machine.swapUsed ?? 0)} of ${format.memory(machine.swapSize)}`
        : undefined,
    ],
    [
      'Network',
      on && machine.download !== undefined && machine.upload !== undefined
        ? `↓ ${format.speed(machine.download)}  ↑ ${format.speed(machine.upload)}`
        : undefined,
    ],
    ['Fan', on && machine.fan ? `${Math.round(machine.fan)} rpm` : undefined],
    ['Locked', machine.locked],
  ];
  const known = rows.filter(([, value]) => value);
  if (!known.length) return null;
  return (
    <>
      <h3 className="sub">Details</h3>
      <dl className="facts">
        {known.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

const inMenu = ['drain', 'move', 'shutdown', 'powerOff'];
function Impact({ machine }: { machine: Machine }) {
  const format = useFormat();
  const { apps, guests } = useImpact(machine.id);
  if (!apps.length && !guests.length) return null;
  const parts = [
    guests.length && format.plural(guests.length, 'machine'),
    apps.length && format.plural(apps.length, 'app'),
  ];
  return <span className="quiet impact">Takes {parts.filter(Boolean).join(' and ')} offline</span>;
}
function Found({ machine, first }: { machine: Machine; first?: string }) {
  const item = machine as unknown as AnyItem;
  const offers = useOffers(machine);
  const mayShell = useMay('shell');
  const mayLogs = useMay('logs');
  const mayMute = useMay('alerts');
  const terminal = mayShell && machine.state === 'online' && can(machine, 'terminal');
  const logs = mayLogs && can(machine, 'logs');
  const [wanted, setTab] = useState(first ?? 'overview');
  const tab = logs && wanted === 'logs' ? 'logs' : 'overview';
  const [asked, setAsked] = useState<string | null>(null);
  const [live, setLive] = useState(true);
  const look = useGlow(fromBelow);
  const log = useLogs('machine', machine.id, live, tab === 'logs');
  const view = useRows(log.lines);
  useEffect(() => keepPlace({ tab: tab === 'overview' ? undefined : tab }));
  const note = useNote(machine);

  const on = machine.state === 'online';
  const reboot = on ? offers.get('reboot') : undefined;
  const start = !on && machine.state !== 'starting' ? offers.get('start') : undefined;
  const pause = offers.get('pauseApps');
  const allow = offers.get('allowApps');
  const usual = new Set(['reboot', 'start', 'pauseApps', 'allowApps', ...inMenu]);
  const more = [
    ...(on ? inMenu.flatMap((name) => offers.get(name) ?? []) : []),
    ...[...offers.values()].filter((offer) => !usual.has(offer.id)),
  ];
  const question = more.find((offer) => offer.id === asked);
  const asks = (offer: Offer) => Object.keys(offer.input ?? {}).length > 0;
  return (
    <Frame
      lead={<ItemMark item={machine} size={42} />}
      title={machine.name}
      note={note}
      className={tab === 'logs' ? 'logs-body' : ''}
      actions={
        <>
          {terminal && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => pushView({ name: 'terminal', id: `machine/${machine.id}` })}
            >
              <Icon name="terminal" /> Terminal
            </Button>
          )}
          {more.length > 0 && (
            <More>
              {more.map((offer, i) => (
                <span key={offer.id} className="contents">
                  {i > 0 && offer.id === 'shutdown' && <MoreRule />}
                  {asks(offer) ? (
                    <MoreItem
                      icon={offer.id === 'move' ? 'swap' : 'forward'}
                      label={`${offer.name}…`}
                      run={() => setAsked(offer.id)}
                    />
                  ) : (
                    <MoreAction action={offer} on={machine} />
                  )}
                </span>
              ))}
            </More>
          )}
        </>
      }
      bar={
        logs && (
          <>
            <Tabs
              label="Section"
              options={[
                { value: 'overview', label: 'Overview' },
                { value: 'logs', label: 'Logs' },
              ]}
              value={tab}
              onValueChange={setTab}
            />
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
        )
      }
      foot={
        (mayMute || reboot || start || (pause && allow)) && (
          <>
            {pause && allow && machine.takesApps !== undefined && (
              <PlaceSwitch machine={machine} pause={pause} allow={allow} />
            )}
            {mayMute && <MuteSwitch machine={machine} />}
            <span className="grow" />
            {reboot && <Impact machine={machine} />}
            {reboot && <ActionButton action={reboot} item={item} />}
            {start && <ActionButton action={start} item={item} />}
          </>
        )
      }
    >
      {tab === 'logs' ? (
        <Logs log={log} view={view} />
      ) : (
        <>
          {question && <Ask key={question.id} action={question} item={item} onDone={() => setAsked(null)} />}
          <Figure machine={machine} />
          <Gauges machine={machine} />
          <Updates machine={machine} />
          <Guests machine={machine} />
          <Apps machine={machine} />
          <Storage machine={machine} />
          <Details machine={machine} />
        </>
      )}
    </Frame>
  );
}
