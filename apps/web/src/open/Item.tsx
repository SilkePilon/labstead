import { type FieldInfo, labelOf } from '@labstead/sdk';
import { useState } from 'react';
import { Button } from '../components/arc/button/button';
import { Area, Meter } from '../dither/charts';
import { TroubleEdge } from '../dither/trouble';
import { useFormat, useMinute } from '../format';
import { useItem, useItems, useMay, useMe } from '../live/hooks';
import { type AnyItem, actionsFor, can, kindOf } from '../live/kinds';
import { periods, useSeriesOf, type Values } from '../live/series';
import { pushView, type View } from '../state/ui';
import { ActionAct } from '../ui/act';
import { Icon, isIcon } from '../ui/icon';
import { ItemMark, troubleOf } from '../ui/mark';
import { ActionButton, Ask, InputButton } from './ask';
import { isFact } from './brief';
import { Value } from './facts';
import { sentenceOf, usePeriod, valueAt } from './period';
import { Related } from './related';
import { Frame } from './Sheet';

const CHARTS = 6;
const POINTS = 140;
const IN_HEAD = 1;

export default function ItemView({ name, id }: View) {
  useMinute();
  const { item, state } = useItem(name, id);
  const kind = kindOf(name);
  if (!item || !kind)
    return (
      <Frame lead={<Icon name={isIcon(kind?.icon) ? kind.icon : 'help'} size={18} />} title={kind?.name ?? 'Not found'}>
        <p className="none">{state === 'loading' ? 'Loading…' : `${kind?.name ?? 'This item'} not found`}</p>
      </Frame>
    );
  return <Found item={item as AnyItem} />;
}

function Found({ item }: { item: AnyItem }) {
  const format = useFormat();
  const kind = kindOf(item.kind)!;
  const me = useMe();
  const [asked, setAsked] = useState<string | null>(null);
  const { period, zoom, tabs } = usePeriod();
  const fields = Object.entries(kind.fields);
  const states = kind.state ? kind.fields[kind.state]?.states : undefined;
  const now = kind.state ? states?.[String(item[kind.state])] : undefined;
  const bad = troubleOf(item) === 'down';
  const since = typeof item.since === 'number' ? item.since : undefined;
  const actions = actionsFor(item).filter((action) => me?.can[action.permission] !== 'block');
  const terminal = useMay('shell') && can(item, 'terminal') && item.state === 'running';
  const question = actions.find((action) => action.id === asked);
  const charts = fields
    .filter(([field, info]) => info.history && !info.hidden && typeof item[field] === 'number')
    .slice(0, CHARTS);
  const charted = new Set(charts.map(([field]) => field));
  const sizes = new Set(fields.flatMap(([, info]) => info.of ?? []));
  const problem = typeof item.problem === 'string' ? item.problem : undefined;
  const facts = fields.filter(
    ([field, info]) =>
      isFact(item[field], info) && !charted.has(field) && !sizes.has(field) && field !== 'since' && field !== 'problem',
  );
  const buttonOf = (action: (typeof actions)[number]) =>
    action.input && Object.keys(action.input).length ? (
      <InputButton
        key={action.id}
        action={action}
        on={asked === action.id}
        onAsk={() => setAsked(asked === action.id ? null : action.id)}
      />
    ) : action.confirm || action.strong ? (
      <ActionButton key={action.id} action={action} item={item} />
    ) : (
      <ActionAct key={action.id} action={action} on={item} />
    );
  return (
    <Frame
      lead={<ItemMark item={item} size={42} />}
      title={item.name}
      note={
        now ? (
          <span className={bad ? 'bad' : undefined}>
            {since && item.state !== 'running' && item.state !== 'online'
              ? `${now.label} since ${format.since(since)}`
              : now.label}
          </span>
        ) : (
          kind.name
        )
      }
      actions={
        <>
          {charts.length > 0 && tabs}
          {actions.slice(0, IN_HEAD).map(buttonOf)}
          {terminal && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => pushView({ name: 'terminal', id: `${item.kind}/${item.id}` })}
            >
              <Icon name="terminal" /> Terminal
            </Button>
          )}
          {item.link && /^https?:\/\//i.test(item.link) && (
            <Button size="sm" variant="secondary" onClick={() => window.open(item.link, '_blank', 'noopener')}>
              <Icon name="out" /> Open
            </Button>
          )}
        </>
      }
      foot={actions.length > IN_HEAD && actions.slice(IN_HEAD).map(buttonOf)}
    >
      {problem && (
        <div className="notice">
          {bad && <TroubleEdge />}
          <Icon name="alert" size={18} />
          <p>{problem}</p>
        </div>
      )}
      {question && <Ask key={question.id} action={question} item={item} onDone={() => setAsked(null)} />}
      {charts.length > 0 && <Charts item={item} charts={charts} period={period} zoom={zoom} />}
      {facts.length > 0 && (
        <dl className="facts">
          {facts.map(([field, info]) => (
            <div key={field}>
              <dt>{labelOf(field, info)}</dt>
              <dd>
                <Value item={item} field={field} info={info} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {item.kind === 'app' && <Stats app={item.id} />}
      <Related item={item} />
    </Frame>
  );
}

function Stats({ app }: { app: string }) {
  const format = useFormat();
  const stats = useItems('stat')
    .items.filter((stat) => stat.app === app)
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  if (!stats.length) return null;
  return (
    <>
      <h3 className="sub">Statistics</h3>
      <dl className="facts">
        {stats.map((stat) => (
          <div key={stat.id}>
            <dt>{stat.name}</dt>
            <dd>
              {format.join([
                format.parts.count(stat.value).join(''),
                stat.unit && stat.unit.toLowerCase() !== stat.name.toLowerCase() ? stat.unit : '',
              ])}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

const rises = (values: Values): Values =>
  values.map((value, i) =>
    i === 0 || value === null || values[i - 1] === null
      ? null
      : Math.max(0, value >= values[i - 1]! ? value - values[i - 1]! : value),
  );
function Charts({
  item,
  charts,
  period,
  zoom,
}: {
  item: AnyItem;
  charts: [string, FieldInfo][];
  period: keyof typeof periods;
  zoom: (steps: number) => void;
}) {
  const format = useFormat();
  const [hover, setHover] = useState<number | null>(null);
  const series = useSeriesOf(
    charts.map(([field]) => ({ kind: item.kind, id: item.id, field })),
    period,
    POINTS,
  );
  return (
    <>
      <div className="trio">
        {charts.map(([field, info], i) => {
          const values = info.counter ? rises(series.values[i] ?? []) : (series.values[i] ?? []);
          const at = valueAt(values, hover);
          const total = info.counter
            ? values.reduce<number>((sum, value) => sum + (value ?? 0), 0)
            : (item[field] as number);
          const shown = hover === null ? total : at;
          const size = info.of ? item[info.of] : undefined;
          const share = typeof size === 'number' && size > 0 && shown !== null ? shown / size : null;
          const [value, unit] = format.field(shown, info, field);
          return (
            <div key={field} className="stat">
              <span>{labelOf(field, info)}</span>
              <p className="big tab">
                {value}
                <small>{share === null ? unit : `${unit}, ${Math.round(share * 100)}%`}</small>
              </p>
              <Area values={values} hover={hover} onHover={setHover} onTurn={zoom} className="stat-plot" />
              {share !== null && <Meter value={share} rows={3} />}
            </div>
          );
        })}
      </div>
      <p className="when tab">
        {hover === null
          ? sentenceOf[period]
          : format.at(series.from + (series.to - series.from) * hover, periods[period])}
      </p>
    </>
  );
}
