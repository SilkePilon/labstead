import type { LogRow } from '@labstead/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import { at } from '../live/base';
import { faultOf } from '../live/call';
import { useLost } from '../live/hooks';
import { HOUR } from '../live/series';
import { readStream } from '../live/stream';
import { serverNow } from '../live/time';
import { type Line, lineOf } from './log-line';

export const FIRST = 1000;
const OLDER = 500;
const MOST = 5000;
const AGAIN = [1000, 3000, 8000, 20_000];

const pathOf = (kind: string, id: string, query: Record<string, string | number | undefined>) => {
  const all = new URLSearchParams({ kind, id });
  for (const [name, value] of Object.entries(query)) if (value !== undefined) all.set(name, String(value));
  return at(`/api/logs?${all}`);
};
const same = (a: LogRow, b: LogRow) => a.time === b.time && a.text === b.text && a.from === b.from;
export function fresh(known: readonly LogRow[], rows: readonly LogRow[]) {
  const last = known.at(-1)?.time;
  if (last === undefined) return rows;
  const edge = known.filter(({ time }) => time === last);
  return rows.filter((row) => row.time > last || (row.time === last && !edge.some((old) => same(old, row))));
}

export type LogState = 'loading' | 'live' | 'paused' | 'ended' | 'failed';
export function useLogs(kind: string, id: string, live: boolean, on = true) {
  const lost = useLost();
  const [lines, setLines] = useState<readonly Line[]>([]);
  const [state, setState] = useState<LogState>('loading');
  const [fault, setFault] = useState('');
  const [turn, setTurn] = useState(0);
  const [older, setOlder] = useState<'idle' | 'busy' | 'none'>('idle');
  const [skipped, setSkipped] = useState(0);
  const known = useRef<readonly Line[]>([]);
  const keys = useRef({ up: 0, down: -1 });
  const began = useRef(false);
  const show = (next: readonly Line[]) => {
    known.current = next;
    setLines(next);
  };

  useEffect(() => {
    if (!on) return;
    if (!live && began.current) return setState((now) => (now === 'live' ? 'paused' : now));
    if (lost) return;
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;
    const open = async () => {
      const since = known.current.at(-1)?.time ?? serverNow() - HOUR;
      try {
        for await (const { name, data } of readStream(
          pathOf(kind, id, { since, lines: FIRST, follow: 1 }),
          stop.signal,
        )) {
          if (name === 'trouble') throw new Error((data as { message: string }).message);
          if (name === 'end') return setState('ended');
          const { rows, skipped: left } = data as { rows: LogRow[]; skipped?: number };
          tries = 0;
          began.current = true;
          setState('live');
          if (left) setSkipped((n) => n + left);
          const next = fresh(known.current, rows);
          if (next.length) show([...known.current, ...next.map((row) => lineOf(row, keys.current.up++))].slice(-MOST));
        }
        if (!stop.signal.aborted) throw new Error('The connection was closed');
      } catch (error) {
        if (stop.signal.aborted) return;
        setFault(faultOf(error));
        if (!began.current || tries >= AGAIN.length) return setState('failed');
        timer = setTimeout(open, AGAIN[tries++]);
      }
    };
    void open();
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [kind, id, live, on, lost, turn]);

  const loadOlder = useCallback(
    async (search?: string) => {
      setOlder('busy');
      const until = (known.current[0]?.time ?? serverNow()) - 1;
      const found: LogRow[] = [];
      try {
        for await (const { name, data } of readStream(
          pathOf(kind, id, { until, lines: OLDER, search: search || undefined }),
          new AbortController().signal,
        )) {
          if (name === 'trouble') throw new Error((data as { message: string }).message);
          if (name === 'end') break;
          found.push(...(data as { rows: LogRow[] }).rows);
        }
      } catch (error) {
        setFault(faultOf(error));
      }
      if (found.length) {
        keys.current.down -= found.length;
        const from = keys.current.down;
        show([...found.map((row, i) => lineOf(row, from + i)), ...known.current].slice(0, MOST * 2));
      }
      setOlder(found.length ? 'idle' : 'none');
    },
    [kind, id],
  );
  const isEmpty = on && state === 'live' && !lines.length && older === 'idle';
  useEffect(() => {
    if (isEmpty) void loadOlder();
  }, [isEmpty, loadOlder]);
  return { lines, state, fault, skipped, older, loadOlder, retry: () => (setState('loading'), setTurn((n) => n + 1)) };
}
