import type { AppChange } from '@labstead/protocol';
import { Fragment, useState } from 'react';
import { Area } from '../dither/charts';
import { useFormat } from '../format';
import { useWork } from '../live/action';
import { run } from '../live/call';
import { useCall, useMay } from '../live/hooks';
import type { ItemOf } from '../live/kinds';
import { periods, useSeries } from '../live/series';
import { Axis, valueAt } from '../open/period';
import { Icon, isIcon } from '../ui/icon';
import { Step } from '../ui/step';

const POINTS = 260;
const CLOSE = 30;
const WIDEST = 880;
const authorOf = (who: string) => {
  const name = who.replace(/\[bot\]$/, '');
  return name === who ? who : name.charAt(0).toUpperCase() + name.slice(1);
};
const iconOf = ({ icon }: AppChange) => (isIcon(icon) ? icon : 'sliders');

function Undo({ app, change, onNear }: { app: string; change: AppChange; onNear: () => void }) {
  const work = useWork(`undo ${app} ${change.id}`, () => run('apps.undo', { id: app, change: change.id }));
  const [sure, setSure] = useState(false);
  const busy = ['asking', 'busy', 'approval'].includes(work.phase);
  if (work.phase === 'done') return <span className="trail-done">Rolled back</span>;
  return (
    <button
      type="button"
      className="trail-act"
      data-sure={sure || undefined}
      disabled={busy}
      title={work.phase === 'failed' ? work.fault : undefined}
      onFocus={onNear}
      onBlur={() => setSure(false)}
      onClick={() => {
        if (!sure) return setSure(true);
        setSure(false);
        work.run();
      }}
    >
      {work.phase === 'approval'
        ? 'Pending approval'
        : busy
          ? 'Rolling back…'
          : sure
            ? 'Confirm'
            : work.phase === 'failed'
              ? 'Retry'
              : 'Roll back'}
    </button>
  );
}

export function AppChanges({ app }: { app: ItemOf<'app'> }) {
  const format = useFormat();
  const may = useMay('change');
  const { data: rows = [], state, fault } = useCall('apps.changes', { id: app.id, days: 30 }, { every: 60_000 });
  const series = useSeries('app', app.id, 'memory', 'month', POINTS);
  const [hover, setHover] = useState<number | null>(null);
  const [near, setNear] = useState<string | null>(null);
  const { values, from, to } = series;
  const apart = CLOSE / Math.min(WIDEST, innerWidth);
  const groups: { u: number; rows: AppChange[] }[] = [];
  for (const row of rows) {
    const u = (row.time - from) / (to - from);
    if (u < 0) continue;
    const last = groups.at(-1);
    if (last && last.u - u < apart) last.rows.push(row);
    else groups.push({ u: Math.min(1, u), rows: [row] });
  }
  const shown = hover === null ? (app.memory ?? null) : valueAt(values, hover);
  const [value, unit] = shown === null ? ['–', ''] : format.parts.memory(shown);
  return (
    <div className="trail">
      <div className="figure">
        <div className="stat">
          <span>Memory</span>
          <p className="big tab">
            {value}
            <small>{unit}</small>
          </p>
        </div>
        <p className="figure-line tab">
          {hover === null ? 'Last 30 days' : format.at(from + hover * (to - from), periods.month)}
        </p>
      </div>
      <div className="trail-chart">
        <Area
          values={values}
          top={Math.max(...values.map((one) => one ?? 0), 1) * 1.3}
          hover={hover}
          onHover={setHover}
          className="chart"
        />
        {groups.map((group) => {
          const first = group.rows[0]!;
          const on = group.rows.some(({ id }) => id === near) || undefined;
          const bad = group.rows.some(({ broke }) => broke) || undefined;
          return (
            <Fragment key={first.id}>
              <span className="trail-line" data-on={on} data-bad={bad} style={{ left: `${group.u * 100}%` }} />
              <span
                className="trail-mark"
                data-on={on}
                data-bad={bad}
                style={{ left: `clamp(13px, ${group.u * 100}%, calc(100% - 13px))` }}
                onPointerEnter={() => setNear(first.id)}
                onPointerLeave={() => setNear(null)}
              >
                <Icon name={iconOf(first)} size={14} />
              </span>
            </Fragment>
          );
        })}
      </div>
      <Axis period="month" from={from} to={to} />
      {!rows.length ? (
        <p className="none">{state === 'loading' ? 'Loading changes…' : (fault ?? 'No changes in 30 days')}</p>
      ) : (
        <ul className="trail-list" onPointerLeave={() => setNear(null)}>
          {rows.map((row) => (
            <li key={row.id} data-on={row.id === near || undefined} onPointerEnter={() => setNear(row.id)}>
              <Icon name={iconOf(row)} size={17} />
              <span className="trail-what cut">
                <b>{row.what}</b>
                <span className="tab">
                  {row.from && row.to ? <Step from={row.from} to={row.to} /> : (row.to ?? row.from)}
                </span>
                {row.broke && <span className="bad">Outage</span>}
              </span>
              <span className="trail-who cut">{authorOf(row.who)}</span>
              <span className="trail-when cut tab">{format.ago(row.time)}</span>
              {may && row.undo ? (
                <Undo app={app.id} change={row} onNear={() => setNear(row.id)} />
              ) : row.link && /^https?:\/\//.test(row.link) ? (
                <a className="trail-act" href={row.link} target="_blank" rel="noreferrer">
                  View commit
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
