import type { LogRow } from '@labstead/protocol';
import {
  addLine,
  isContinued,
  isOpenTrace,
  isThrown,
  patternOf,
  type Reading,
  readLine,
} from '@labstead/protocol/reading';

export interface Line extends LogRow {
  key: number;
  one: Reading;
  kin: string;
  mark: string;
}
export interface Entry extends Line {
  lines: readonly Line[];
}
export interface Row extends Entry {
  all: Entry[];
}
export interface LogFilter {
  level?: 'warn' | 'error';
  from?: string;
  like?: string;
  without?: readonly string[];
  loose?: boolean;
  raw?: boolean;
}

const NEAR = 12;
const LONGEST = 60 * 60_000;
const TOGETHER = 2000;
const MOST_BELOW = 400;

const marksOf = ({ level, from }: LogRow, one: Reading) => {
  const kin = `${level} ${patternOf(one)}`;
  return { kin, mark: `${from ?? ''} ${kin}` };
};
export const lineOf = (row: LogRow, key: number): Line => {
  const one = readLine(row.text);
  return { ...row, key, one, ...marksOf(row, one) };
};
export const matches = ({ text, from }: LogRow, find: string) =>
  `${text} ${from ?? ''}`.toLowerCase().includes(find.trim().toLowerCase());

const alone = new WeakMap<Line, Entry>();
const entryOf = (line: Line) => {
  const entry = alone.get(line) ?? { ...line, lines: [line] };
  alone.set(line, entry);
  return entry;
};
export function joined(lines: readonly Line[]): Entry[] {
  const entries: Entry[] = [];
  const last = new Map<string | undefined, number>();
  for (const line of lines) {
    const at = last.get(line.from);
    const before = at === undefined ? undefined : entries[at]!;
    const belongs =
      before &&
      line.time - before.lines.at(-1)!.time <= TOGETHER &&
      before.lines.length < MOST_BELOW &&
      (isContinued(line.text) || line.one.note !== undefined || (isOpenTrace(before.one) && isThrown(line.text)));
    if (!belongs) {
      last.set(line.from, entries.length);
      entries.push(entryOf(line));
      continue;
    }
    const { note, message } = line.one;
    const one = addLine(before.one, note ? `${note}: ${message}` : line.text);
    const marks = one.message === before.one.message ? {} : marksOf(before, one);
    entries[at!] = { ...before, one, ...marks, lines: [...before.lines, line] };
  }
  return entries;
}

const passes = (entry: Entry, { level, from, like, without }: LogFilter) =>
  (!level || entry.level === 'error' || entry.level === level) &&
  (!from || entry.from === from) &&
  (!like || entry.kin === like) &&
  !without?.includes(entry.kin);

export function rowsOf(
  entries: readonly Entry[],
  find: string,
  filter: LogFilter,
  apart: ReadonlySet<number> = new Set(),
): Row[] {
  const wanted = find.trim();
  const shown = entries.filter(
    (entry) => passes(entry, filter) && (!wanted || entry.lines.some((line) => matches(line, wanted))),
  );
  if (wanted || filter.loose || filter.raw || filter.like) return shown.map((entry) => ({ ...entry, all: [entry] }));
  const rows: Row[] = [];
  for (const entry of shown) {
    let at = -1;
    for (let i = rows.length - 1; i >= Math.max(0, rows.length - NEAR) && at < 0; i--) {
      const row = rows[i]!;
      if (row.mark === entry.mark && entry.time - row.time <= LONGEST && !apart.has(row.key)) at = i;
    }
    if (at < 0) rows.push({ ...entry, all: [entry] });
    else rows[at]!.all.push(entry);
  }
  return rows;
}

const isSame = (a: Row, b: Row) => {
  const [x, y] = [a.all.at(-1)!, b.all.at(-1)!];
  return a.all.length === b.all.length && x.key === y.key && x.lines.length === y.lines.length && a.one === b.one;
};
export function steady(before: ReadonlyMap<number, Row>, rows: readonly Row[]): Row[] {
  return rows.map((row) => {
    const old = before.get(row.key);
    return old && isSame(old, row) ? old : row;
  });
}

export function valuesIn({ all }: Row): [name: string, values: string[]][] {
  const values = new Map<string, Set<string>>();
  for (const { one } of all)
    for (const [name, value] of [...one.pairs, ...one.quiet]) {
      const own = values.get(name) ?? new Set();
      values.set(name, own.add(value));
    }
  return [...values].map(([name, own]) => [name, [...own]]);
}
const steps = [1, 2, 5, 10, 15, 30, 60].map((seconds) => seconds * 1000);
export function spanOf(lines: readonly Line[], now: number, slots: number, full: number) {
  const first = lines[0]?.time ?? 0;
  const hour = slots * steps.at(-1)!;
  const cut = lines.length >= full && first > now - hour;
  const step = cut ? steps.find((one) => one * (slots - 1) >= now - first)! : steps.at(-1)!;
  return { step, from: Math.floor(now / step) * step + step - slots * step };
}
export const sourceOf = (name: string) => (name.length > 22 ? name.split(/\.|::|\//).at(-1) || name : name);
