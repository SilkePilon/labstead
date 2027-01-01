import type { Reach, Restart } from '@labstead/sdk';
import { recommendedMemory } from '@labstead/sdk';
import { useMemo } from 'react';
import { Meter } from '../../dither/charts';
import { LimitChart } from '../../dither/limit';
import { useFormat } from '../../format';
import { useItems, useMay } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { useSeriesOf } from '../../live/series';
import { pushView } from '../../state/ui';
import { Card, type Options, pickTurn, Square, useSquareGlow, Words, withOwn } from '../../ui/card';
import { useDraft } from '../../ui/draft';
import { Icon, type IconName } from '../../ui/icon';
import { Light } from '../../ui/light';
import { Logo, MachineLogo } from '../../ui/logo';
import { Big, FootAct, Under } from '../../widgets/parts';
import { LEAST, MINUTE, reachNames, restartNames, snap, stepped } from './spec';
import { type AppSetup, machineOf, put } from './state';

type App = ItemOf<'app'>;
type Machine = ItemOf<'machine'>;
interface Props {
  app: App;
  setup: AppSetup;
}
const GIB = 1024 ** 3;
const repoOf = (image: string) => image.replace(/@.*$/, '').replace(/:[^/:]*$/, '');
const FEW_MACHINES = 5;
const lockOf = ({ view }: AppSetup, key: keyof NonNullable<AppSetup['view']>['locks']) => view?.locks[key];
const Locked = ({ why }: { why: string }) => (
  <p className="foot set-lock">
    <Icon name="lock" size={13} />
    <span>{why}</span>
  </p>
);

function Amount({ value, steady }: { value: number; steady: boolean }) {
  const [number, unit] = useFormat().parts.memory(value);
  const exact = value >= GIB ? String(+(value / GIB).toFixed(2)) : number;
  const even = (value / GIB).toFixed(value < 4 * GIB ? 2 : 1);
  const rest = value >= GIB && even.startsWith(exact) ? even.slice(exact.length) : '';
  return (
    <Big
      value={
        <>
          {exact}
          <span className="set-rest" data-on={steady || undefined} aria-hidden>
            <span>{rest}</span>
          </span>
        </>
      }
      unit={`${unit} limit`}
    />
  );
}

function Memory({ app, setup }: Props) {
  const format = useFormat();
  const { base, now, view } = setup;
  const machines = useItems('machine').items;
  const parts = useItems('part').items.filter((part) => part.app === app.id);
  const main = parts.filter(({ image }) => image && setup.base.image && repoOf(image) === repoOf(setup.base.image));
  const alone = main.length === 0 || main.length === parts.length;
  const copies = Math.max(1, main.length || (app.replicas ?? 1));
  const targets = alone
    ? [{ kind: 'app', id: app.id, field: 'memory' }]
    : main.map(({ id }) => ({ kind: 'part', id, field: 'memory' }));
  const series = useSeriesOf(targets, 'week');
  const each = useMemo(
    () =>
      (series.values[0] ?? []).map((_, at) => {
        const known = series.values.flatMap((values) => values[at] ?? []);
        return known.length ? Math.max(...known) / (alone ? copies : 1) : Number.NaN;
      }),
    [series.values, alone, copies],
  );
  const seen = each.some(Number.isFinite);
  const peak = Math.max(view?.use.memory.peak ?? 0, ...each.filter(Number.isFinite));
  const most = Math.max(4 * GIB, ...machines.map(({ memorySize }) => memorySize ?? 0));
  const advice = peak ? Math.max(view?.use.memory.advice ?? 0, recommendedMemory(peak)) : null;
  const save = (memory: number | null) =>
    put(app.id, base, { memory, ...(now.reserved && memory && now.reserved > memory ? { reserved: memory } : {}) });
  const draft = useDraft(now.memory ?? 0, (memory) => save(memory || null));
  const limit = draft.value;
  const reserved = now.reserved ? (limit ? Math.min(now.reserved, limit) : now.reserved) : 0;
  const over = limit > 0 && limit < peak;
  const near = limit > 0 && !over && limit < peak * 1.08;
  const why = lockOf(setup, 'memory');
  const turn = (steps: number) =>
    draft.turn((from) => (from ? stepped(from, steps, most) : steps < 0 && advice ? advice : 0));
  return (
    <Card
      icon="memory"
      title="Memory"
      aside="Last 7 days"
      area="tall"
      onTurn={why ? undefined : turn}
      onLeave={draft.settle}
    >
      {limit ? <Amount value={limit} steady={draft.moving} /> : <Big value="No limit" size={34} />}
      {reserved > 0 && <p className="amount tab set-key">{format.memory(reserved)} reserved</p>}
      <div className="set-fill" inert={Boolean(why)}>
        {seen || limit > 0 ? (
          <LimitChart
            values={seen ? each : [0, 0]}
            peak={peak}
            limit={limit}
            reserved={reserved}
            label="Memory limit"
            text={limit ? format.memory(limit) : 'No limit'}
            min={LEAST}
            max={most}
            moving={draft.moving}
            snap={(value) => snap(value, most)}
            onMove={draft.move}
            onTurn={turn}
            onDone={draft.settle}
          />
        ) : null}
      </div>
      <div className="set-foot-row">
        <span className={over ? 'set-peak bad' : near ? 'set-peak warn-text' : 'set-peak'}>
          {peak ? `Peak ${format.memory(peak)}` : 'No history yet'}
          {(over || near) && <Icon name="alert" size={15} />}
        </span>
        {why ? (
          <span className="set-ok cut" title={why}>
            <Icon name="lock" size={14} /> {why}
          </span>
        ) : advice === null ? null : advice === limit && !draft.moving ? (
          <span className="set-ok">
            <Icon name="check" size={15} weight={2} /> Recommended
          </span>
        ) : (
          <button
            type="button"
            className="act"
            onClick={() => {
              draft.settle();
              save(advice);
            }}
          >
            {now.memory ? 'Use recommended' : 'Limit to'} {format.memory(advice)}
          </button>
        )}
      </div>
    </Card>
  );
}

const cores: Options = [
  [1, '1'],
  [2, '2'],
  [4, '4'],
  [0, 'None'],
];
function Cpu({ app, setup }: Props) {
  const { base, now, view } = setup;
  const value = now.cpu ?? 0;
  const why = lockOf(setup, 'cpu');
  const options = withOwn(cores, value, String(+value.toFixed(2)));
  const pick = (cpu: number) => put(app.id, base, { cpu: cpu || null });
  const peak = view?.use.cpu.peak;
  return (
    <Card icon="cpu" title="CPU" onTurn={why ? undefined : pickTurn(options, value, pick)}>
      <Big
        value={value ? +value.toFixed(2) : 'No limit'}
        unit={value ? (value === 1 ? 'core' : 'cores') : undefined}
        size={value ? undefined : 28}
      />
      <Under>{peak == null ? 'No history yet' : `Peak ${+peak.toFixed(2)} cores`}</Under>
      {why ? <Locked why={why} /> : <Words label="CPU limit" options={options} value={value} onPick={pick} />}
    </Card>
  );
}

const waits: Options = [
  [MINUTE, '1'],
  [3 * MINUTE, '3'],
  [10 * MINUTE, '10'],
  [0, 'Off'],
];
function Health({ app, setup }: Props) {
  const { base, now } = setup;
  const value = now.wait ?? 0;
  const why = lockOf(setup, 'wait');
  const minutes = +(value / MINUTE).toFixed(1);
  const options = withOwn(waits, value, value < MINUTE ? `${value / 1000} s` : String(minutes));
  const pick = (wait: number) => put(app.id, base, { wait: wait || null });
  return (
    <Card icon="activity" title="Health check" onTurn={why ? undefined : pickTurn(options, value, pick)}>
      <Big
        value={value ? (value < MINUTE ? value / 1000 : minutes) : why ? 'None' : 'Off'}
        unit={value ? (value < MINUTE ? 's' : 'min') : undefined}
        size={value || !why ? undefined : 34}
      />
      <Under>{value ? 'until unhealthy' : 'Not checked'}</Under>
      {why ? <Locked why={why} /> : <Words label="Unhealthy after" options={options} value={value} onPick={pick} />}
    </Card>
  );
}

const policies: Restart[] = ['always', 'failure', 'never'];
const policyNotes = { always: 'After a crash or reboot', failure: 'After a crash', never: 'Stays off' } as const;
function Policy({ app, setup }: Props) {
  const { base, now } = setup;
  const policy = now.restart ?? 'never';
  return (
    <Card icon="restart" title="Restart">
      <Big value={restartNames[policy]} size={30} />
      <Under>{policyNotes[policy]}</Under>
      <Words
        label="Restart"
        options={policies.map((one, i) => [i, one === 'failure' ? 'Crash' : restartNames[one]])}
        value={policies.indexOf(policy)}
        onPick={(i) => put(app.id, base, { restart: policies[i]! })}
      />
    </Card>
  );
}

const MOST_SQUARES = 3;
function Replicas({ app, setup }: Props) {
  const { base, now } = setup;
  const count = now.replicas ?? 1;
  const why = lockOf(setup, 'replicas');
  if (count > MOST_SQUARES || count === 0 || (why && count > 1))
    return (
      <Card icon="copy" title="Replicas">
        <Big value={count} />
        {why ? (
          <Locked why={why} />
        ) : (
          <Words
            label="Replicas"
            options={withOwn(
              [
                [1, '1'],
                [2, '2'],
                [3, '3'],
              ],
              count,
              String(count),
            )}
            value={count}
            onPick={(replicas) => put(app.id, base, { replicas })}
          />
        )}
      </Card>
    );
  const turn = (steps: number) => {
    const replicas = Math.max(1, Math.min(MOST_SQUARES, count + steps));
    if (replicas !== count) put(app.id, base, { replicas });
  };
  return (
    <Card icon="copy" title="Replicas" aside={count} onTurn={why ? undefined : turn}>
      <div className="set-row">
        {[1, 2, 3].map((n) => (
          <Square
            key={n}
            on={n <= count}
            label={n === 1 ? '1 replica' : `${n} replicas`}
            off={Boolean(why) && n > 1}
            note={why}
            onPick={() => put(app.id, base, { replicas: n })}
          >
            {why && n > 1 ? <Icon name="lock" size={17} /> : <Logo name={app.logo} label={app.name} size={24} />}
          </Square>
        ))}
      </div>
      <p className="foot">
        <span className="cut" title={why}>
          {why ?? (count === 1 ? 'No failover' : `Tolerates ${count - 1} ${count === 2 ? 'failure' : 'failures'}`)}
        </span>
      </p>
    </Card>
  );
}

const ways: [Reach, IconName][] = [
  ['public', 'globe'],
  ['private', 'shield'],
  ['local', 'lock'],
];
function Exposure({ app, setup }: Props) {
  const { base, now } = setup;
  const why = lockOf(setup, 'reach');
  const routes = useItems('route').items.filter((route) => route.app === app.id);
  const address = routes[0]?.host ?? app.hosts?.[0] ?? app.link?.replace(/^https?:\/\/|\/$/g, '');
  return (
    <Card icon="globe" title="Exposure" aside={now.reach && now.reach !== 'local' ? reachNames[now.reach] : undefined}>
      <div className="set-row">
        {ways.map(([id, icon]) => (
          <Square
            key={id}
            on={now.reach === id}
            label={reachNames[id]}
            off={Boolean(why) && now.reach !== id}
            note={why}
            onPick={() => put(app.id, base, { reach: id })}
          >
            <Icon name={icon} size={20} />
          </Square>
        ))}
      </div>
      <p className="foot">
        <span className="set-address" title={why}>
          {why ?? (now.reach === 'local' ? reachNames.local : (address ?? 'No address'))}
        </span>
      </p>
    </Card>
  );
}

interface Spot {
  name: string;
  machine?: Machine;
  reason?: string;
}
function Host({ spot, on, onPick }: { spot: Spot; on: boolean; onPick: () => void }) {
  const look = useSquareGlow();
  const { machine, name, reason } = spot;
  const off = Boolean(reason) && !on;
  return (
    <button
      type="button"
      role="radio"
      className="set-host"
      aria-checked={on}
      aria-disabled={off || undefined}
      onClick={() => !off && onPick()}
    >
      <span className="set-square">
        <Light on={on} look={look} />
        <span className="set-mark">
          {machine ? <MachineLogo machine={machine} size={22} /> : <Icon name="server" size={20} />}
        </span>
      </span>
      <span className="text">
        <b>{machine?.name ?? name}</b>
        <span className={on && reason ? 'warn-text' : undefined}>{reason ?? machine?.arch ?? ''}</span>
      </span>
    </button>
  );
}
function Machines({ app, setup }: Props) {
  const { base, now, view } = setup;
  const machines = useItems('machine').items;
  const why = lockOf(setup, 'machines');
  const here = new Set((app.machines ?? []).flatMap((id) => machineOf(machines, id)?.id ?? []));
  const names = [...new Set([...(base.machines ?? []), ...Object.keys(view?.machineLocks ?? {})])];
  const spots: Spot[] = (names.length ? names : [...here])
    .map((name) => ({ name, machine: machineOf(machines, name), reason: view?.machineLocks[name] }))
    .sort((a, b) => (a.machine?.name ?? a.name).localeCompare(b.machine?.name ?? b.name, 'en', { numeric: true }));
  const wanted = now.machines ?? spots.map(({ name }) => name);
  const able = spots.filter(({ reason }) => !reason).map(({ name }) => name);
  const all = able.every((name) => wanted.includes(name));
  const pick = (name: string) => {
    const next = all ? [name] : able.filter((one) => (one === name ? !wanted.includes(one) : wanted.includes(one)));
    put(app.id, base, { machines: next.length ? next : able });
  };
  if (!spots.length)
    return (
      <Card icon="server" title="Machine" area="wide">
        <Big value="Not known" size={28} />
        {why && <Locked why={why} />}
      </Card>
    );
  if (spots.length < 3)
    return (
      <Card icon="server" title={spots.length === 1 ? 'Machine' : 'Machines'} area="wide">
        <div className="set-hosts" role="radiogroup" aria-label="Machine" inert={Boolean(why)}>
          {spots.map((spot) => (
            <Host key={spot.name} spot={spot} on={wanted.includes(spot.name)} onPick={() => pick(spot.name)} />
          ))}
        </div>
        {why ? (
          <Locked why={why} />
        ) : (
          <p className="foot">
            <span className="cut">{spots.find(({ reason }) => reason)?.reason ?? 'Runs on every machine'}</span>
          </p>
        )}
      </Card>
    );
  const archs = [...new Set(spots.map(({ machine }) => machine?.arch ?? 'other'))].sort();
  const on = spots.filter(({ machine }) => machine && here.has(machine.id));
  const few = spots.length < FEW_MACHINES;
  const reasons = spots.flatMap(({ name, machine, reason }) => (reason ? [`${machine?.name ?? name}: ${reason}`] : []));
  const runs =
    on.length === 1 ? on[0]!.machine!.name : on.length === spots.length ? 'all machines' : `${on.length} machines`;
  return (
    <Card icon="server" title="Machines" aside={on.length ? `Runs on ${runs}` : undefined} area="wide">
      <div
        className="set-archs"
        data-many={spots.length > 8 || undefined}
        inert={Boolean(why)}
        style={{ ['--all' as string]: spots.length, ['--groups' as string]: archs.length }}
      >
        {archs.map((arch) => {
          const list = spots.filter(({ machine }) => (machine?.arch ?? 'other') === arch);
          const causes = [...new Set(list.flatMap(({ reason }) => reason ?? []))];
          const stuck = list.filter(({ reason }) => reason).length;
          return (
            <div key={arch} className="set-arch" style={{ ['--own' as string]: list.length }}>
              <div>
                {list.map(({ name, machine, reason }) => (
                  <span key={name} data-here={(machine && here.has(machine.id)) || undefined}>
                    <Square
                      on={wanted.includes(name)}
                      label={machine?.name ?? name}
                      off={Boolean(reason) && !wanted.includes(name)}
                      note={reason && `${machine?.name ?? name}: ${reason}`}
                      onPick={() => pick(name)}
                    >
                      {machine ? <MachineLogo machine={machine} size={22} /> : <Icon name="server" size={20} />}
                    </Square>
                    <span>{machine?.name ?? name}</span>
                  </span>
                ))}
              </div>
              {!few && (
                <p>
                  <b>{arch}</b>
                  {!stuck
                    ? ''
                    : causes.length === 1
                      ? stuck === list.length
                        ? causes[0]
                        : `${stuck}: ${causes[0]}`
                      : `${stuck} not possible`}
                </p>
              )}
            </div>
          );
        })}
      </div>
      {why ? (
        <Locked why={why} />
      ) : few && reasons.length ? (
        <p className="foot">
          <span className="cut" title={reasons.join('\n')}>
            {reasons.join(', ')}
          </span>
        </p>
      ) : (
        !all && (
          <button type="button" className="set-reset" onClick={() => put(app.id, base, { machines: able })}>
            Allow all
          </button>
        )
      )}
    </Card>
  );
}

function Storage({ app, setup }: Props) {
  const format = useFormat();
  const { base, now } = setup;
  const why = lockOf(setup, 'storage');
  const volumes = useItems('volume').items;
  const own = now.storage ?? [];
  const known = own.map((one) => ({
    ...one,
    volume: volumes.find((volume) => volume.id === one.id || volume.from.some(({ id }) => id === one.id)),
  }));
  const main = [...known].sort(
    (a, b) => (b.volume?.used ?? 0) - (a.volume?.used ?? 0) || (b.size ?? 0) - (a.size ?? 0),
  )[0];
  if (!main)
    return (
      <Card icon="drive" title="Storage">
        <Big value="None" size={28} />
        <Under>Stateless app</Under>
      </Card>
    );
  const { used } = main.volume ?? {};
  const size = main.size ?? main.volume?.size;
  const [value, unit] =
    used === undefined
      ? [size ? format.bytes(size) : format.plural(own.length, 'folder'), '']
      : format.parts.bytes(used);
  const first = base.storage?.find(({ id }) => id === main.id)?.size;
  const grown = first !== undefined && main.size !== first;
  const resize = (next: number) =>
    put(app.id, base, {
      storage: own.flatMap((one) =>
        one.size === undefined ? [] : [{ id: one.id, size: one.id === main.id ? next : one.size }],
      ),
    });
  return (
    <Card icon="drive" title="Storage" aside={own.length > 1 ? `${own.length} volumes` : undefined}>
      <Big
        value={value}
        unit={size && used !== undefined ? `of ${format.bytes(size)}` : unit}
        size={used === undefined ? 28 : 36}
      />
      {used !== undefined && size ? <Meter value={used / size} className="bar set-meter" /> : null}
      {main.grows && first && !why ? (
        <FootAct>
          <button type="button" className="act" onClick={() => resize(grown ? first : first * 2)}>
            {grown ? 'Undo' : `Expand to ${format.bytes(first * 2)}`}
          </button>
        </FootAct>
      ) : why ? (
        <Locked why={why} />
      ) : (
        <p className="foot">
          <span className="cut" title={main.path}>
            {main.path}
          </span>
        </p>
      )}
    </Card>
  );
}

function Variables({ app, setup }: Props) {
  const list = setup.now.variables ?? [];
  const secrets = list.filter(({ secret }) => secret !== undefined).length;
  return (
    <Card icon="code" title="Variables">
      <Big value={list.length} />
      <Under>{secrets ? `${secrets} ${secrets === 1 ? 'secret' : 'secrets'}` : 'No secrets'}</Under>
      <FootAct>
        <button type="button" className="act" onClick={() => pushView({ name: 'variables', id: app.id })}>
          {lockOf(setup, 'variables') ? 'View' : 'Edit'}
        </button>
      </FootAct>
    </Card>
  );
}

export function AppSettings({ app, setup }: Props) {
  const may = useMay('change');
  const { view, stage, state, fault } = setup;
  if (!view)
    return (
      <p className="none">
        {state === 'loading' ? 'Loading settings…' : (fault ?? 'The settings of this app are not available')}
      </p>
    );
  const copies = !view.locks.replicas || view.locks.restart || view.setup.restart === undefined;
  return (
    <div className="set-board" inert={!may || (stage !== 'idle' && stage !== 'failed')}>
      <Memory app={app} setup={setup} />
      <Cpu app={app} setup={setup} />
      <Health app={app} setup={setup} />
      {copies ? <Replicas app={app} setup={setup} /> : <Policy app={app} setup={setup} />}
      <Exposure app={app} setup={setup} />
      <Machines app={app} setup={setup} />
      <Storage app={app} setup={setup} />
      <Variables app={app} setup={setup} />
    </div>
  );
}
