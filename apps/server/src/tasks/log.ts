import type { LineLevel, Me, TaskLine, TaskLines, TaskLog } from '@labstead/protocol';
import type { Core } from '../core.ts';
import { createHider, levelOfLine, plainLines } from './clean.ts';
import { type Line, type LogRow, type LogRows, PER_CHUNK } from './log-rows.ts';

const SAVE_MS = 2000;
const DAY = 86_400_000;
const KEEP_DAYS = 30;
const KEEP_BAD_DAYS = 90;

interface Open {
  row: LogRow;
  lines: Line[];
  hide: ReturnType<typeof createHider>;
  last: string;
  lastError?: string;
  saving?: NodeJS.Timeout;
}

export const createTaskLogs = (core: Core, rows: LogRows) => {
  const live = new Map<string, Open>();

  const save = (open: Open) => {
    clearTimeout(open.saving);
    open.saving = undefined;
    core.db.batch(() => {
      rows.put(open.row.id, open.lines);
      rows.save(open.row);
    });
  };
  const reopen = (id: string): Open | undefined => {
    const row = rows.get(id);
    if (!row) return undefined;
    const last = rows.chunks(id, row.lines).at(-1) ?? [];
    const lines = last.length < PER_CHUNK ? last : [];
    return { row: { ...row, ended: null }, lines, last: last.at(-1)?.text ?? '', hide: createHider() };
  };
  const openFor = (id: string, about: LogRow['about'], by: string): Open => {
    const fresh = () => ({
      row: { id, about, by, lines: 0, ended: null, bad: false },
      ...{ lines: [], last: '', hide: createHider() },
    });
    const open = live.get(id) ?? reopen(id) ?? fresh();
    live.set(id, open);
    return open;
  };
  const known = (id: string): LogRow | undefined => live.get(id)?.row ?? rows.get(id);

  const read = (id: string, after: number): Line[] => {
    const open = live.get(id);
    const first = open?.lines[0]?.at ?? Number.POSITIVE_INFINITY;
    const stored = after + 1 >= first ? [] : rows.chunks(id, after).flat();
    return [...stored.filter(({ at }) => at < first), ...(open?.lines ?? [])].filter(({ at }) => at > after);
  };

  return {
    add(
      { id, about, by, part }: { id: string; about: () => LogRow['about']; by: string; part: string },
      text: string,
      level?: LineLevel,
    ): (TaskLog & { last: string }) | undefined {
      const plain = plainLines(text);
      if (!plain.length) return undefined;
      const open = openFor(id, live.has(id) ? [] : about(), by);
      const { row } = open;
      for (const one of plain) {
        const safe = open.hide(one);
        if (safe === undefined) continue;
        const found = level ?? levelOfLine(safe);
        row.lines++;
        open.last = safe;
        open.lines.push({ at: row.lines, time: Date.now(), text: safe, part, ...(found && { level: found }) });
        if (found === 'error') {
          row.bad = true;
          open.lastError = safe;
        }
        if (open.lines.length < PER_CHUNK) continue;
        save(open);
        open.lines = [];
        rows.shorten(id);
      }
      open.saving ??= setTimeout(() => save(open), SAVE_MS).unref();
      return { id, lines: row.lines, last: open.last };
    },
    fill(id: string, { kind, id: item, name }: LogRow['about'][number], given: Pick<Line, 'time' | 'part' | 'text'>[]) {
      if (!rows.get(id)) {
        const lines = given.map((line, i) => ({ ...line, at: i + 1 }));
        const about = [{ kind, id: item, name, ...(kind === 'app' && { app: item }) }];
        rows.put(id, lines);
        rows.save({ id, about, by: '', lines: lines.length, ended: lines.at(-1)?.time ?? 0, bad: true });
      }
      return { id, lines: known(id)!.lines };
    },
    close(id: string, failed: boolean) {
      const open = live.get(id);
      if (!open) return;
      open.row.ended = Date.now();
      if (failed) open.row.bad = true;
      save(open);
      live.delete(id);
    },
    lastError: (id: string) => live.get(id)?.lastError,
    about(id: string): TaskLog | undefined {
      const row = known(id);
      return row && { id, lines: row.lines };
    },
    last: (id: string, count: number): TaskLine[] => read(id, (known(id)?.lines ?? 0) - count),
    page(id: string, after: number, limit: number): TaskLines {
      let part: string | undefined;
      const lines = read(id, after)
        .slice(0, limit)
        .map(({ part: own, ...line }): TaskLine => {
          const same = own === part;
          part = own;
          return same ? line : { ...line, part: own };
        });
      return { lines, total: known(id)?.lines ?? 0 };
    },
    sees(me: Me, id: string): boolean {
      const row = known(id);
      if (!row) return false;
      if (!row.about.length) return core.access.rule(me, 'logs') !== 'block' && (me.apps === null || row.by === me.id);
      return row.about.every(({ kind, id: item, app }) => {
        const found = core.items.one(kind, item);
        if (core.access.rule(me, 'logs', app) === 'block') return false;
        if (found) return core.access.sees(me, found);
        return me.apps === null || (app !== undefined && me.apps.includes(app));
      });
    },
    restarted: () => rows.closeAll(Date.now()),
    prune: (now = Date.now()) => rows.prune(now - KEEP_DAYS * DAY, now - KEEP_BAD_DAYS * DAY),
    stop() {
      for (const open of live.values()) save(open);
      live.clear();
    },
  };
};
export type TaskLogs = ReturnType<typeof createTaskLogs>;
