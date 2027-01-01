import { shortNames } from '@labstead/protocol/reading';
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../components/arc/button/button';
import { Bars } from '../dither/charts';
import { installEdges } from '../dither/edge';
import { still } from '../dither/engine';
import { useFormat, useMinute } from '../format';
import { serverNow } from '../live/time';
import { Icon } from '../ui/icon';
import { LogRow } from './LogRow';
import { spanOf } from './log-line';
import { FIRST, type useLogs } from './use-logs';
import type { Rows } from './use-rows';
import './logs.css';

const SLOTS = 60;
const NEAR_TOP = 30;
const NEAR_END = 26;

export function Logs({ log, view }: { log: ReturnType<typeof useLogs>; view: Rows }) {
  const { rows, find, filter, act } = view;
  const format = useFormat();
  useMinute(10_000);
  const list = useRef<HTMLOListElement>(null);
  const stick = useRef(true);
  const held = useRef<{ key: number; top: number } | null>(null);
  const [behind, setBehind] = useState(false);
  const [slot, setSlot] = useState<number | null>(null);
  const { lines, state, older, loadOlder } = log;
  const names = useMemo(() => [...new Set(lines.flatMap(({ from }) => from ?? []))].sort(), [lines]);
  const listed = names.join();
  const parts = useMemo(() => shortNames(names), [listed]);
  const several = names.length > 1;
  useLayoutEffect(installEdges, []);
  const { step, from } = spanOf(lines, serverNow(), SLOTS, FIRST);
  const slotOf = ({ time }: { time: number }) => Math.floor((time - from) / step);

  const stacks = useMemo(() => {
    const count = Array.from({ length: SLOTS }, () => ({ info: 0, warn: 0, error: 0 }));
    for (const { all } of rows)
      for (const entry of all)
        if (entry.time >= from)
          count[Math.min(SLOTS - 1, slotOf(entry))]![entry.level === 'debug' ? 'info' : entry.level]++;
    return count.map(({ info, warn, error }, i) => ({
      key: String(i),
      total: info + warn + error,
      parts: [
        { value: error, tone: '#e05a65' },
        { value: warn, tone: '#e5a95e' },
        { value: info, tone: 'tint' },
      ],
    }));
  }, [rows, from, step]);
  const days = useMemo(() => rows.map(({ time }) => format.day(time)), [rows, format]);
  const recent = stacks.reduce((sum, { total }) => sum + total, 0);

  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    if (held.current) {
      const row = node.querySelector<HTMLElement>(`[data-key="${held.current.key}"]`);
      if (row) node.scrollTop = row.offsetTop - held.current.top;
      held.current = null;
    } else if (stick.current) node.scrollTop = node.scrollHeight;
  }, [rows]);

  const bottom = () => {
    stick.current = true;
    setBehind(false);
    list.current!.scrollTo({ top: list.current!.scrollHeight, behavior: still() ? 'auto' : 'smooth' });
  };
  const jump = () => {
    const found = slot === null ? undefined : rows.find(({ all }) => all.some((entry) => slotOf(entry) >= slot));
    const row = list.current?.querySelector<HTMLElement>(`[data-key="${found?.key}"]`);
    if (!row) return;
    stick.current = false;
    list.current!.scrollTo({ top: row.offsetTop - 40, behavior: still() ? 'auto' : 'smooth' });
  };
  const more = () => {
    const node = list.current!;
    const first = [...node.querySelectorAll<HTMLElement>('[data-key]')][0];
    stick.current = false;
    if (first) held.current = { key: Number(first.dataset.key), top: first.offsetTop - node.scrollTop };
    void loadOlder(find.trim());
  };

  if (state === 'loading' && !lines.length) return <p className="none">Loading logs…</p>;
  if (state === 'failed' && !lines.length)
    return (
      <div className="none logs-fault">
        <p>{log.fault}</p>
        <Button size="sm" variant="secondary" onClick={log.retry}>
          Retry
        </Button>
      </div>
    );
  return (
    <div className="logs">
      <div className="logs-volume" onClick={jump}>
        <Bars
          stacks={stacks}
          hover={slot}
          onHover={setSlot}
          top={Math.max(5, ...stacks.map(({ total }) => total))}
          className="logs-bars"
        />
        <p className="tab">
          <span>{format.clock(from)}</span>
          <span>
            {slot === null
              ? `${recent ? format.plural(recent, 'line') : 'No lines'} in the last ${step === 60_000 ? 'hour' : format.plural((step * SLOTS) / 60_000, 'minute')}`
              : `${step < 60_000 ? format.seconds(from + slot * step) : format.clock(from + slot * step)}, ${format.plural(stacks[slot]!.total, 'line')}`}
          </span>
          <span>Now</span>
        </p>
      </div>
      <ol
        ref={list}
        className={`logs-list${several ? ' several' : ''}${filter.raw ? ' raw' : ''}`}
        onScroll={(event) => {
          const node = event.currentTarget;
          const low = node.scrollHeight - node.clientHeight - node.scrollTop < NEAR_END;
          if (!held.current) stick.current = low;
          if (low === behind) setBehind(!low);
          if (node.scrollTop < NEAR_TOP && older === 'idle' && !low && !held.current) more();
        }}
      >
        <li className="logs-older">
          {older === 'none' ? (
            <span>{find.trim() ? 'No older results' : 'Start of the logs'}</span>
          ) : (
            <button type="button" disabled={older === 'busy'} onClick={more}>
              {older === 'busy' ? 'Loading…' : find.trim() ? 'Search older lines' : 'Load older lines'}
            </button>
          )}
        </li>
        {rows.map((row, i) => (
          <Fragment key={row.key}>
            {days[i] !== (i ? days[i - 1] : 'Today') && <li className="logs-day">{days[i]}</li>}
            <LogRow
              row={row}
              find={find}
              part={several ? (parts.get(row.from ?? '') ?? '') : undefined}
              same={row.from === rows[i - 1]?.from}
              hot={slot !== null && row.all.some((entry) => slotOf(entry) === slot)}
              raw={filter.raw}
              format={format}
              act={act}
            />
          </Fragment>
        ))}
      </ol>
      {!rows.length && (
        <p className="none">
          {find.trim()
            ? `No results for “${find.trim()}”`
            : lines.length
              ? 'No lines with this filter'
              : older === 'busy'
                ? 'Loading older lines…'
                : 'No lines'}
        </p>
      )}
      {state === 'failed' && (
        <button type="button" className="logs-down" onClick={log.retry}>
          <Icon name="restart" size={15} weight={2} /> Connect again
        </button>
      )}
      {behind && rows.length > 0 && state !== 'failed' && (
        <button type="button" className="logs-down" onClick={bottom}>
          <Icon name="down" size={15} weight={2} /> Jump to latest
        </button>
      )}
    </div>
  );
}
