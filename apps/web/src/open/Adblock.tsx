import { type ReactNode, useMemo, useState } from 'react';
import { Bars, Dither, Meter, useTone } from '../dither/charts';
import { type Paint, ramp } from '../dither/engine';
import { glow } from '../dither/trouble';
import { HOUR, MINUTE, useFormat, useMinute } from '../format';
import { useCall, useItems } from '../live/hooks';
import { pluginOf } from '../live/kinds';
import { pushView, type View } from '../state/ui';
import { Chip, Task, Tasks } from '../ui/act';
import { DeviceMark } from '../ui/device';
import { Icon } from '../ui/icon';
import { AppMark, Logo, MachineMark } from '../ui/logo';
import { Field, Tabs } from '../ui/tabs';
import { stacksOf, useQuiet } from '../widgets/network/dns';
import { Pause } from '../widgets/network/pause';
import { type Adblock, sharpShare, useAdblock } from '../widgets/network/use-adblock';
import { ActOn, useOfferOf } from '../widgets/offers';
import { RowMenu } from './row-menu';
import { Frame } from './Sheet';
import './adblock.css';

const TOP = 8;
const FEW = 3;
const ROW = 34;
const QUIET = '#7f97c4';
interface Asked {
  domain: string;
  queries?: number;
  blocked?: boolean;
}
const questionOf = (item: Adblock, answers: string, never?: string) => {
  for (const { plugin } of item.from) {
    const found = pluginOf(plugin)?.questions.find(
      ({ on, list, output, input }) =>
        on === 'adblock' &&
        list &&
        output[answers] &&
        output.queries &&
        !(never && output[never]) &&
        Object.values(input ?? {}).every((field) => field.optional),
    );
    if (found) return found.id;
  }
  return undefined;
};
const MINUTELY = { every: 60_000 };
const useAsked = (item: Adblock | undefined, question: string | undefined) =>
  useCall('questions.ask', item && question ? { question, kind: 'adblock', id: item.id, input: {} } : null, MINUTELY);
const useDomains = (item: Adblock | undefined) => useAsked(item, item && questionOf(item, 'domain'));

const wide = new Set(['co', 'com', 'org', 'net', 'gov', 'ac', 'edu']);
export function splitDomain(domain: string): [before: string, main: string] {
  const parts = domain.split('.');
  const length = parts.length > 2 && parts.at(-1)!.length === 2 && wide.has(parts.at(-2)!) ? 3 : 2;
  const main = parts.slice(-length).join('.');
  return [domain.slice(0, domain.length - main.length), main];
}

function Domains({ item }: { item: Adblock }) {
  const format = useFormat();
  const { data, state, fault, again } = useDomains(item);
  const offerOf = useOfferOf();
  const [side, setSide] = useState<'asked' | 'blocked'>('asked');
  if (state === 'none') return null;
  const onSide = side === 'blocked';
  const every = (Array.isArray(data) ? data : []) as Asked[];
  const sideOf = (isBlocked: boolean) => every.filter(({ blocked }) => Boolean(blocked) === isBlocked);
  const rows = sideOf(onSide)
    .sort((a, b) => (b.queries ?? 0) - (a.queries ?? 0))
    .slice(0, TOP);
  const tall = Math.min(TOP, Math.max(sideOf(true).length, sideOf(false).length)) * ROW;
  const most = Math.max(1, rows[0]?.queries ?? 1);
  const action = onSide ? 'allowDomain' : 'blockDomain';
  const may = Boolean(offerOf(item, action));
  const label = onSide ? 'Allow' : 'Block';
  return (
    <section className="dns-card dns-domains">
      <Tabs
        size="sm"
        label="Domains"
        options={[
          { value: 'asked', label: 'Most requested' },
          { value: 'blocked', label: 'Most blocked' },
        ]}
        value={side}
        onValueChange={(next) => setSide(next as typeof side)}
      />
      {rows.length ? (
        <ul className="tab" data-may={may || undefined} style={{ minHeight: tall }}>
          {rows.map(({ domain, queries = 0 }) => {
            const [before, main] = splitDomain(domain);
            return (
              <li key={domain}>
                <span className="cut" title={domain}>
                  <i>{before}</i>
                  {main}
                </span>
                <Meter value={queries / most} rows={4} tone={onSide ? undefined : QUIET} />
                <b>{format.count(queries)}</b>
                {may && (
                  <ActOn action={action} on={item} input={{ domain }} part={domain} label={label} done={`${label}ed`} />
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="none" style={{ minHeight: tall }}>
          {state === 'loading' ? (
            'Loading…'
          ) : state === 'lost' ? (
            <button type="button" className="link" onClick={() => void again()}>
              {fault ?? 'Not available'}, retry
            </button>
          ) : onSide ? (
            'Nothing blocked'
          ) : (
            'No queries yet'
          )}
        </p>
      )}
      <Rule item={item} />
    </section>
  );
}
function Rule({ item }: { item: Adblock }) {
  const offerOf = useOfferOf();
  const [text, setText] = useState('');
  const domain = text
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/|\/.*$/g, '');
  const valid = /^(\*\.)?([a-z0-9_-]+\.)+[a-z0-9-]{2,}$/.test(domain);
  const allow = offerOf(item, 'allowDomain');
  const block = offerOf(item, 'blockDomain');
  if (!allow && !block) return null;
  return (
    <div className="domain-rule">
      <Field label="Domain to allow or block" value={text} onValueChange={setText} />
      {valid && allow && (
        <ActOn action="allowDomain" on={item} input={{ domain }} part={domain} label="Allow" done="Allowed" />
      )}
      {valid && block && (
        <ActOn action="blockDomain" on={item} input={{ domain }} part={domain} label="Block" done="Blocked" />
      )}
    </div>
  );
}

interface Asker {
  name: string;
  ip?: string;
  queries: number;
  blocked?: number;
}
type Row = Asker & { key: string; mark: ReactNode; note?: string; go?: () => void };
const inCluster = /^10\.(42|244|233)\./;
const inDocker = /^172\.(1[7-9]|2\d|3[01])\.\d+\.1$/;
function useAskers(item: Adblock, count: (value: number) => string): Row[] {
  const { data } = useAsked(item, questionOf(item, 'name', 'domain'));
  const devices = useItems('device').items;
  const machines = useItems('machine').items;
  const platforms = useItems('platform').items;
  const inside =
    platforms.find(({ type }) => type === 'cluster') ?? platforms.find(({ type }) => type === 'containers');
  const hidden = inside?.type === 'cluster' ? inCluster : inside ? inDocker : undefined;
  const asked = (Array.isArray(data) ? data : []) as Asker[];
  const shared = asked.filter(({ ip }) => ip && hidden?.test(ip) && !machines.some(({ ips }) => ips?.includes(ip)));
  const sum = (field: 'queries' | 'blocked') => shared.reduce((total, one) => total + (one[field] ?? 0), 0);
  const noteOf = ({ ip, name, queries, blocked }: Asker) =>
    [ip !== name && ip, blocked ? `${count(blocked)} blocked` : queries ? 'none blocked' : '']
      .filter(Boolean)
      .join(', ');
  const rows = asked
    .filter((one) => !shared.includes(one))
    .map((one): Row => {
      const { ip, name } = one;
      const machine = machines.find(({ ips }) => ip && ips?.includes(ip));
      const device = devices.find(({ ips }) => ip && ips?.includes(ip));
      const isNamed = device && !isCode(device.name);
      return {
        ...one,
        key: ip ?? name,
        name: machine?.name ?? (isNamed ? device.name : isCode(name) ? 'Unknown device' : name),
        note: noteOf({ ...one, name: '' }),
        mark: machine ? (
          <MachineMark machine={machine} size={34} />
        ) : device ? (
          <DeviceMark device={device} size={34} />
        ) : (
          <Chip icon="screen" size={34} />
        ),
        ...(machine
          ? { go: () => pushView({ name: 'machine', id: machine.id }) }
          : device && { go: () => pushView({ name: 'device', id: device.id }) }),
      };
    });
  if (shared.length && inside)
    rows.push({
      key: 'shared',
      name: inside.type === 'cluster' ? 'Cluster network' : 'Docker network',
      note: 'Devices behind it are hidden',
      queries: sum('queries'),
      blocked: sum('blocked'),
      mark: <AppMark name={inside.logo} label={inside.name} size={34} />,
    });
  return rows.sort((a, b) => b.queries - a.queries);
}
const isCode = (name: string) => /^([0-9a-f]{2}:){5}[0-9a-f]{2}$|^[\d.]+$|^[0-9a-f:]{6,}$/i.test(name);

function Askers({ item }: { item: Adblock }) {
  const format = useFormat();
  const rows = useAskers(item, format.count);
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  return (
    <section className="dns-card">
      <h3>
        Devices
        {rows.length > FEW && (
          <button type="button" onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show all ${rows.length}`}
          </button>
        )}
      </h3>
      <Tasks open>
        {rows.slice(0, all ? undefined : FEW).map(({ key, mark, name, note, queries, go }) => (
          <Task key={key} lead={mark} title={name} note={note} side={format.count(queries)} go={go} />
        ))}
      </Tasks>
    </section>
  );
}
function Lists({ item, listed, at }: { item: Adblock; listed: number; at: number }) {
  const format = useFormat();
  const refresh = useOfferOf()(item, 'refresh');
  const tone = useTone(QUIET);
  const paint = useMemo<Paint>(() => {
    const steps = ramp(tone);
    return (frame) => glow(frame, steps, 0.82, (u, v) => 0.62 * v * v * (0.72 + 0.28 * Math.cos((u - 0.62) * 4)));
  }, [tone]);
  return (
    <section className="dns-card dns-lists">
      <h3>Block lists</h3>
      <p className="big tab">
        {format.count(listed)}
        <small>domains</small>
      </p>
      <p>{at ? `Updated ${format.past(at)}` : 'Never updated'}</p>
      {refresh && <ActOn action="refresh" on={item} label="Update" done="Updated" />}
      <Dither paint={paint} className="dns-floor" />
    </section>
  );
}
const HOURS_APART = 4;
const ALL = 'all';
export default function AdblockView({ id }: View) {
  const format = useFormat();
  useMinute();
  const [picked, setPicked] = useState(id ?? ALL);
  const now = useAdblock(picked === ALL ? undefined : picked);
  const quiet = useQuiet();
  const [hover, setHover] = useState<number | null>(null);
  const { list, all, state, hours, from, queries, blocked, share, down, paused, until, sources } = now;
  const item = list[0];
  const asked = useDomains(item);
  const { only } = sources;
  const hour = hover === null ? null : hours[hover]!;
  const listed = list.some((one) => one.listed !== undefined)
    ? list.reduce((total, one) => total + (one.listed ?? 0), 0)
    : undefined;
  const listsAt = Math.max(0, ...list.map((one) => one.listsAt ?? 0));
  return (
    <Frame
      loading={now.loading || asked.state === 'loading'}
      lead={only?.logo ? <Logo name={only.logo} label={only.name} size={22} /> : <Icon name="shield" size={18} />}
      title="Ad blocking"
      note={
        down ? (
          <span className="bad">Down</span>
        ) : !item ? undefined : paused ? (
          until ? (
            `Paused until ${format.clock(until)}`
          ) : (
            'Paused'
          )
        ) : (
          (only?.name ?? 'Running')
        )
      }
      actions={
        item && (
          <>
            {list.length === 1 && (
              <RowMenu
                item={item}
                actions={[
                  ...(paused
                    ? []
                    : [
                        { id: 'pause', label: 'Pause for 5 minutes', input: { time: 5 * MINUTE } },
                        { id: 'pause', label: 'Pause for 1 hour', input: { time: HOUR } },
                      ]),
                  'refresh',
                ]}
              />
            )}
            <Pause now={now} />
          </>
        )
      }
      bar={
        all.length > 1 && (
          <Tabs
            label="Server"
            options={[{ value: ALL, label: 'All' }, ...all.map((one) => ({ value: one.id, label: one.name }))]}
            value={picked}
            onValueChange={setPicked}
          />
        )
      }
    >
      {item ? (
        <>
          <div className="figure">
            <p className="big tab">
              {hour ? sharpShare(hour.blocked, hour.total) : (share ?? '–')}
              <small>% blocked</small>
            </p>
            <p className="figure-line">
              {hour
                ? `${format.count(Math.round(hour.total))} queries from ${format.clock(from + hover! * HOUR)} to ${format.clock(from + (hover! + 1) * HOUR)}`
                : `${format.count(queries)} queries, ${format.count(blocked)} blocked in 24 hours`}
            </p>
          </div>
          <Bars className="chart low" stacks={stacksOf(hours, quiet)} hover={hover} onHover={setHover} />
          <div className="axis tab" aria-hidden>
            {hours.map((_, i) =>
              i % HOURS_APART === HOURS_APART / 2 ? (
                <span key={i} style={{ left: `${((i + 0.5) / hours.length) * 100}%` }}>
                  {format.clock(from + i * HOUR)}
                </span>
              ) : null,
            )}
          </div>
          <div className="dns-cards">
            <Domains key={item.id} item={item} />
            <div className="dns-side">
              <Askers key={`askers ${item.id}`} item={item} />
              {listed !== undefined && <Lists item={item} listed={listed} at={listsAt} />}
            </div>
          </div>
        </>
      ) : (
        state !== 'loading' && <p className="none">No ad blocking found</p>
      )}
    </Frame>
  );
}
