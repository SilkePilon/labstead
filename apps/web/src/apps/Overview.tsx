import { exposure } from '@labstead/sdk';
import { type ReactNode, useMemo, useState } from 'react';
import { Area } from '../dither/charts';
import { TroubleEdge } from '../dither/trouble';
import { type Format, useFormat, useMinute } from '../format';
import { useCall, useIssues, useItems, useSums } from '../live/hooks';
import { type AnyItem, actionsFor, type ItemOf, isPlain, kindOf, type Offer } from '../live/kinds';
import { DAY, HOUR, useKnownOf, useSeriesOf, type Values } from '../live/series';
import { briefOf } from '../open/brief';
import { IssueAct, viewOfIssue } from '../open/issue';
import { valueAt } from '../open/period';
import { useRelated } from '../open/related';
import { pushView } from '../state/ui';
import { ActionAct } from '../ui/act';
import { Icon } from '../ui/icon';
import { ItemMark, toneOf } from '../ui/mark';
import { LogOf } from '../updates/Log';
import { Parts, Volumes } from './Parts';
import { reachNames } from './settings/spec';

type App = ItemOf<'app'>;
const isCalm = (action: Offer) => isPlain(action) && !action.strong && action.permission !== 'delete';
const ROWS = 5;
const own = ['part', 'check', 'route', 'platform', 'machine', 'update', 'change', 'event', 'logError', 'issue'];

function Stat({
  name,
  value,
  unit,
  values,
  hover,
  onHover,
}: {
  name: string;
  value: string;
  unit: string;
  values: Values;
  hover: number | null;
  onHover: (u: number | null) => void;
}) {
  return (
    <div className="stat">
      <span>{name}</span>
      <p className="big tab">
        {value}
        <small>{unit}</small>
      </p>
      <Area values={values} hover={hover} onHover={onHover} className="stat-plot" />
    </div>
  );
}
const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <div>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </div>
);
const lastOf = (span: number, format: Format) =>
  span === HOUR ? 'hour' : span < HOUR ? format.plural(span / 60_000, 'minute') : format.plural(span / HOUR, 'hour');
const isWeb = (link: string) => /^https?:\/\//i.test(link);

function Charts({ app, check }: { app: App; check?: ItemOf<'check'> }) {
  const format = useFormat();
  const [hover, setHover] = useState<number | null>(null);
  const targets = useMemo(
    () => [
      ...(app.cpu === undefined ? [] : [{ kind: 'app', id: app.id, field: 'cpu' }]),
      ...(app.memory === undefined ? [] : [{ kind: 'app', id: app.id, field: 'memory' }]),
      ...(check ? [{ kind: 'check', id: check.id, field: 'responseTime' }] : []),
    ],
    [app.id, app.cpu === undefined, app.memory === undefined, check?.id],
  );
  const series = useKnownOf(targets);
  if (!targets.length) return null;
  const now: Record<string, number | undefined> = {
    cpu: app.cpu,
    memory: app.memory,
    responseTime: check?.responseTime,
  };
  const names: Record<string, string> = { cpu: 'CPU', memory: 'Memory', responseTime: 'Response time' };
  return (
    <>
      <div className="trio">
        {targets.map(({ field }, i) => {
          const values = series.values[i] ?? [];
          const shown = hover === null ? now[field] : valueAt(values, hover);
          const [value, unit] =
            shown == null
              ? ['–', '']
              : field === 'cpu'
                ? [(shown * 100).toFixed(1), '% of a core']
                : field === 'memory'
                  ? format.parts.memory(shown)
                  : format.parts.duration(shown);
          return (
            <Stat
              key={field}
              name={names[field]!}
              value={value}
              unit={unit}
              values={values}
              hover={hover}
              onHover={setHover}
            />
          );
        })}
      </div>
      <p className="when tab">
        {hover === null
          ? `Last ${lastOf(series.span, format)}`
          : format.at(series.from + hover * (series.to - series.from), DAY)}
      </p>
    </>
  );
}

function Facts({ app, check }: { app: App; check?: ItemOf<'check'> }) {
  const format = useFormat();
  const machines = useItems('machine').items;
  const routes = useItems('route').items.filter((route) => route.app === app.id);
  const stats = useItems('stat')
    .items.filter((stat) => stat.app === app.id)
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  const { data: changes } = useCall('apps.changes', { id: app.id, days: 30 }, { fresh: 60_000 });
  const restarts = useSums('app', app.restarts === undefined ? undefined : app.id, 'restarts');
  const uptime = useSeriesOf(
    check ? [{ kind: 'check', id: check.id, field: 'up' }] : [],
    90 * DAY,
    90,
    true,
  ).values[0]?.filter((value) => value !== null);
  const hosts = app.machines ?? [];
  const reach = exposure(routes);
  const address = routes[0]?.host ?? app.hosts?.[0];
  const link = app.link && isWeb(app.link) ? app.link : undefined;
  return (
    <dl className="facts">
      {(address || link) && (
        <Fact name="Address">
          {link ? (
            <a className="link" href={link} target="_blank" rel="noreferrer">
              {address ?? link.replace(/^https?:\/\/|\/$/gi, '')}
            </a>
          ) : (
            address
          )}
        </Fact>
      )}
      {app.version && <Fact name="Version">{app.version}</Fact>}
      {hosts.length > 0 && (
        <Fact name="Runs on">
          {hosts.length > 2 && hosts.length === machines.length
            ? 'All machines'
            : hosts.length > 3
              ? format.plural(hosts.length, 'machine')
              : hosts.map((id) => (
                  <button key={id} type="button" className="link" onClick={() => pushView({ name: 'machine', id })}>
                    {machines.find((machine) => machine.id === id)?.name ?? id}
                  </button>
                ))}
        </Fact>
      )}
      {reach && <Fact name="Exposure">{reachNames[reach]}</Fact>}
      {changes?.[0] && <Fact name="Last change">{format.ago(changes[0].time)}</Fact>}
      {restarts !== null && (
        <Fact name="Restarts">{restarts ? `${Math.round(restarts)} in 24 hours` : 'None in 24 hours'}</Fact>
      )}
      {app.replicas !== undefined && app.replicas !== 1 && (
        <Fact name="Ready copies">{`${app.ready ?? 0} of ${app.replicas}`}</Fact>
      )}
      {uptime && uptime.length > 0 && (
        <Fact name="Uptime">{`${+(uptime.reduce((a, b) => a + b, 0) / uptime.length).toFixed(2)}%`}</Fact>
      )}
      {stats.map((stat) => (
        <Fact key={stat.id} name={stat.name}>
          {format.join([
            format.parts.count(stat.value).join(''),
            stat.unit && stat.unit.toLowerCase() !== stat.name.toLowerCase() ? stat.unit : '',
          ])}
        </Fact>
      ))}
    </dl>
  );
}

function Rows({ kind: id, list }: { kind: string; list: AnyItem[] }) {
  const format = useFormat();
  const kind = kindOf(id)!;
  return (
    <section>
      <h3 className="sub">{kind.plural}</h3>
      <div className="rows">
        {list.slice(0, ROWS).map((item) => {
          const action = actionsFor(item).find(isCalm);
          return (
            <div key={item.id} className="row">
              <ItemMark item={item} size={36} />
              <button type="button" className="text part-open" onClick={() => pushView({ name: id, id: item.id })}>
                <b className="cut">{item.name}</b>
                <span className={`cut${toneOf(item) === 'bad' ? ' bad' : ''}`}>{briefOf(item, format)}</span>
              </button>
              {action && <ActionAct action={action} on={item} />}
            </div>
          );
        })}
      </div>
      {list.length > ROWS && (
        <button type="button" className="rows-more" onClick={() => pushView({ name: 'list', id })}>
          {list.length - ROWS} more
        </button>
      )}
    </section>
  );
}

export function Overview({ app }: { app: App }) {
  const format = useFormat();
  useMinute();
  const check = useItems('check').items.find((one) => one.app === app.id);
  const parts = useItems('part').items.filter((part) => part.app === app.id);
  const issue = useIssues().issues.find(
    (one) => (one.app === app.id || one.on === app.id) && (one.tone === 'bad' || one.why),
  );
  const groups = useRelated(app as unknown as AnyItem, own);
  const down = app.state === 'down';
  const volumes = groups.find(({ kind }) => kind === 'volume');
  const open = issue && viewOfIssue(issue);
  return (
    <>
      {(issue || (down && app.problem)) && (
        <div className="notice">
          {(down || issue?.tone === 'bad') && <TroubleEdge />}
          <Icon name="alert" size={18} />
          <p>
            <b>{issue?.title ?? `Down${app.since ? ` since ${format.since(app.since)}` : ''}`}</b>{' '}
            {issue?.why ?? app.problem}
          </p>
          {issue?.fix && <IssueAct issue={issue} go={() => open && pushView(open)} />}
        </div>
      )}
      <Charts app={app} check={check} />
      <Facts app={app} check={check} />
      {(parts.length > 0 || groups.length > 0) && (
        <div className="app-more">
          {parts.length > 0 && <Parts parts={parts} />}
          {volumes && <Volumes volumes={volumes.list as unknown as ItemOf<'volume'>[]} />}
          {groups
            .filter((group) => group !== volumes)
            .map(({ kind, list }) => (
              <Rows key={kind} kind={kind} list={list} />
            ))}
        </div>
      )}
      <LogOf kind="app" id={app.id} />
    </>
  );
}
