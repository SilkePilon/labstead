import { useMemo, useRef, useState } from 'react';
import type { RowActions } from './LogRow';
import { joined, type Line, type LogFilter, type Row, rowsOf, steady } from './log-line';

export function useRows(lines: readonly Line[]) {
  const [find, setFind] = useState('');
  const [filter, setFilter] = useState<LogFilter>({});
  const [apart, setApart] = useState<ReadonlySet<number>>(new Set());
  const before = useRef<ReadonlyMap<number, Row>>(new Map());
  const entries = useMemo(() => joined(lines), [lines]);
  const rows = useMemo(() => {
    const next = steady(before.current, rowsOf(entries, find, filter, apart));
    before.current = new Map(next.map((row) => [row.key, row]));
    return next;
  }, [entries, find, filter, apart]);
  const count = useMemo(() => rows.reduce((sum, { all }) => sum + all.length, 0), [rows]);
  const act = useMemo<RowActions>(
    () => ({
      only: (like) => setFilter((now) => ({ ...now, like })),
      hide: (mark) => setFilter((now) => ({ ...now, without: [...(now.without ?? []), mark] })),
      apart: (keys) => setApart((now) => new Set([...now, ...keys])),
    }),
    [],
  );
  return { rows, count, find, setFind, filter, setFilter, act };
}
export type Rows = ReturnType<typeof useRows>;
