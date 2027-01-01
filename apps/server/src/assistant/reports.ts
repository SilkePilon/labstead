import { randomUUID } from 'node:crypto';
import type { Issue, Report, TalkPart } from '@labstead/protocol';
import type { Core } from '../core.ts';
import { oneLine } from './tools/text.ts';

const DAY = 86_400_000;
const KEPT = 180 * DAY;
interface Row {
  id: string;
  issue: string;
  rule: string;
  target: string;
  title: string;
  text: string;
  parts: string;
  state: Report['state'];
  task: string | null;
  time: number;
}
const reportOf = (row: Row): Report => ({
  id: row.id,
  title: row.title,
  text: row.text,
  state: row.state,
  time: row.time,
  issue: row.issue,
  parts: JSON.parse(row.parts) as TalkPart[],
  ...(row.task ? { task: row.task } : {}),
});
const targetOf = (issue: Issue) => `${issue.kind ?? ''}/${issue.on ?? issue.app ?? issue.id}`;
export const createReports = (core: Core) => {
  const { db } = core;
  const list = () => db.all<Row>('SELECT * FROM assistant_reports ORDER BY time DESC LIMIT 50').map(reportOf);
  core.live.source('reports', () => (core.settings.get().assistant.on ? list() : []));
  core.live.filter('reports', (who) => core.access.rule(who.me, 'logs') === 'allow' && who.me.apps === null);
  const get = (id: string) => {
    const row = db.get<Row>('SELECT * FROM assistant_reports WHERE id = ?', id);
    return row && reportOf(row);
  };
  return {
    list,
    get,
    known(issue: Issue, since: number): Report | undefined {
      const row = db.get<Row>(
        'SELECT * FROM assistant_reports WHERE issue = ? OR (rule = ? AND target = ? AND time > ?) ORDER BY time DESC LIMIT 1',
        issue.id,
        issue.rule,
        targetOf(issue),
        since,
      );
      return row && reportOf(row);
    },
    today: (now: number) =>
      db.get<{ count: number }>('SELECT count(*) AS count FROM assistant_reports WHERE time > ?', now - DAY)?.count ??
      0,
    make(issue: Issue): Report {
      const id = randomUUID();
      db.run(
        "INSERT INTO assistant_reports (id, issue, rule, target, title, text, parts, state, time) VALUES (?, ?, ?, ?, ?, '', '[]', 'busy', ?)",
        id,
        issue.id,
        issue.rule,
        targetOf(issue),
        oneLine(issue.title, 90),
        Date.now(),
      );
      db.run('DELETE FROM assistant_reports WHERE time < ?', Date.now() - KEPT);
      const report = get(id)!;
      core.live.put('reports', [report]);
      return report;
    },
    save(id: string, change: Partial<Pick<Report, 'title' | 'text' | 'state' | 'task' | 'parts'>>): Report {
      const next = { ...get(id)!, ...change };
      db.run(
        'UPDATE assistant_reports SET title = ?, text = ?, state = ?, task = ?, parts = ? WHERE id = ?',
        next.title,
        next.text,
        next.state,
        next.task ?? null,
        JSON.stringify(next.parts ?? []),
        id,
      );
      core.live.put('reports', [next]);
      return next;
    },
    byTask: (task: string) => {
      const row = db.get<Row>("SELECT * FROM assistant_reports WHERE task = ? AND state = 'approval'", task);
      return row && reportOf(row);
    },
    open: () => db.all<Row>("SELECT * FROM assistant_reports WHERE state IN ('busy', 'approval')").map(reportOf),
  };
};
export type Reports = ReturnType<typeof createReports>;
