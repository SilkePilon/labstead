import { useMemo } from 'react';
import { closest, type Span, Spans } from '../../dither/spans';
import { DAY, useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { byAge } from '../../live/lab';
import { useSeriesOf, type Values } from '../../live/series';
import { serverNow } from '../../live/time';
import type { View } from '../../state/ui';
import { ItemMark } from '../../ui/mark';
import { Name } from '../../ui/name';

const HOUR = DAY / 24;
export interface Window {
  length: number;
  parts: number;
  name: string;
}
const whole: Window = { length: 90 * DAY, parts: 90, name: 'Last 90 days' };
const windows: [young: number, Window][] = [
  [3 * HOUR, { length: HOUR, parts: 60, name: 'Last hour' }],
  [2 * DAY, { length: DAY, parts: 96, name: 'Last 24 hours' }],
  [14 * DAY, { length: 7 * DAY, parts: 84, name: 'Last 7 days' }],
];
export const windowOf = (checks: readonly Pick<Check, 'createdAt'>[], now: number) => {
  const age = Math.max(...checks.map(({ createdAt = 0 }) => now - createdAt));
  return windows.find(([young]) => age >= 0 && age < young)?.[1] ?? whole;
};
const WHOLE = 99.5;
const BAD = 95;
export type Check = ItemOf<'check'>;
export interface Row {
  check: Check;
  app?: ItemOf<'app'>;
  days: Values;
  up: number | null;
  down: boolean;
  span: Span;
}
export type DayAt = [row: number, back: number] | null;

export const spanOfDays = (days: Values, down = false): Span => ({
  from: days.some((up) => up !== null) ? days.findIndex((up) => up !== null) / days.length : 1,
  marks: days.flatMap((up, i) => {
    const now = down && i === days.length - 1;
    return now || (up !== null && up < WHOLE) ? [{ at: (i + 0.5) / days.length, bad: now || up! < BAD }] : [];
  }),
});
const mean = (values: Values) => {
  const known = values.filter((value) => value !== null);
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
};
export const viewOfCheck = (check: Check): View =>
  check.app ? { name: 'app', id: check.app } : { name: 'check', id: check.id };

export function useUptime(most?: number) {
  const format = useFormat();
  const { items: checks, state } = useItems('check');
  const { items: apps } = useItems('app');
  const { items: events } = useItems('event');
  const shown = useMemo(
    () =>
      [...checks].sort((a, b) => Number(b.state === 'down') - Number(a.state === 'down') || byAge(a, b)).slice(0, most),
    [checks, most],
  );
  const order = shown.map((check) => check.id).join();
  const window = windowOf(checks, serverNow());
  const targets = useMemo(() => shown.map(({ id }) => ({ kind: 'check', id, field: 'up' })), [order]);
  const series = useSeriesOf(targets, window.length, window.parts, true);
  const rows = useMemo(
    () =>
      shown.map((check, i): Row => {
        const days = series.values[i]?.length ? series.values[i]! : Array<null>(window.parts).fill(null);
        const down = check.state === 'down';
        return {
          check,
          app: apps.find((app) => app.id === check.app),
          days,
          up: mean(days),
          down,
          span: spanOfDays(days, down),
        };
      }),
    [shown, series.values, apps, window],
  );
  const dayText = ([row, back]: [number, number]) => {
    const { days, span, check, down } = rows[row]!;
    const step = window.length / window.parts;
    const day = window.parts - 1 - back;
    const time = serverNow() - back * step;
    const out = span.marks.some((mark) => Math.floor(mark.at * window.parts) === day);
    const event = events.find(
      (one) => one.type === 'outage' && Math.abs(one.at - time) < step && (!one.app || one.app === check.app),
    );
    const what =
      back === 0 && down
        ? 'Down'
        : out
          ? (event?.name ?? 'Brief outage')
          : days[day] === null
            ? 'No data'
            : 'No incidents';
    return `${step < DAY ? format.clock(time) : format.date(time)}, ${what}`;
  };
  return {
    state,
    rows,
    down: checks.filter((check) => check.state === 'down').length,
    share: mean(rows.map((row) => row.up)),
    dayText,
    period: window.name,
  };
}

const percent = (up: number | null) => (up === null ? '–' : `${up >= 99.995 ? 100 : +up.toFixed(2)}%`);
export function Services({
  rows,
  at,
  onAt,
  onPick,
  from,
  size = 24,
  className,
}: {
  rows: Row[];
  at: DayAt;
  onAt: (at: DayAt) => void;
  onPick: (row: Row) => void;
  from?: string;
  size?: number;
  className?: string;
}) {
  const parts = rows[0]?.days.length ?? 1;
  return (
    <div className={`services ${className ?? ''}`}>
      <ul>
        {rows.map((row) => (
          <li key={row.check.id}>
            <button
              type="button"
              className="service"
              onClick={(event) => {
                event.stopPropagation();
                onPick(row);
              }}
            >
              <ItemMark item={row.app ?? row.check} size={size} from={from && `${from}/${row.check.id}`} />
              <span className="cut">
                <Name>{row.check.name}</Name>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Spans
        rows={rows.map((row) => row.span)}
        tall={size > 24 ? 7 : 6}
        hover={at && { row: at[0], u: 1 - (at[1] + 0.5) / parts }}
        onHover={(spot) => onAt(spot && [spot.row, parts - 1 - closest(spot.u, parts, rows[spot.row]!.span.marks)])}
      />
      <ul className="tab">
        {rows.map((row) => (
          <li key={row.check.id} className={row.down ? 'bad' : ''}>
            {row.down ? 'Down' : percent(row.up)}
          </li>
        ))}
      </ul>
    </div>
  );
}
