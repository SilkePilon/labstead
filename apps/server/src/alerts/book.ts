import { randomUUID } from 'node:crypto';
import type { Issue, Mute } from '@labstead/protocol';
import type { Core } from '../core.ts';
import { DAY, MINUTE } from './time.ts';

const KEEP = 90 * DAY;
const SAME_AGAIN = 10 * MINUTE;
export const FOREVER = 0;

export const migrations = [
  {
    id: 'alerts-1',
    sql: `
      CREATE TABLE alerts_issues (
        id TEXT PRIMARY KEY, rule TEXT NOT NULL, target TEXT NOT NULL, kind TEXT, app TEXT, tone TEXT NOT NULL,
        title TEXT NOT NULL, why TEXT, fix TEXT, opens TEXT, since INTEGER NOT NULL, ended INTEGER, sent INTEGER,
        watched INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX alerts_open ON alerts_issues (rule, target, ended);
      CREATE INDEX alerts_ended ON alerts_issues (ended);
      CREATE TABLE alerts_mutes (name TEXT PRIMARY KEY, until INTEGER NOT NULL) WITHOUT ROWID;
      CREATE TABLE alerts_push (
        endpoint TEXT PRIMARY KEY, account TEXT NOT NULL, name TEXT NOT NULL, keys TEXT NOT NULL, added INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE TABLE alerts_keys (name TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
    `,
  },
];

interface Stored {
  id: string;
  rule: string;
  target: string;
  kind: string | null;
  app: string | null;
  tone: 'look' | 'bad';
  title: string;
  why: string | null;
  fix: string | null;
  opens: string | null;
  since: number;
  ended: number | null;
  sent: number | null;
  watched: number;
}
export type Draft = Omit<Issue, 'id' | 'since' | 'ended' | 'muted'> & { id?: string; since?: number };

export const keyOf = (rule: string, on?: string) => `${rule}\n${on ?? ''}`;
const isItem = (name: string) => /^[^/\n]+\/[^\n]+$/.test(name);
const sameText = (a: Issue, b: Draft) =>
  a.title === b.title &&
  a.why === b.why &&
  a.tone === b.tone &&
  a.app === b.app &&
  a.opens === b.opens &&
  JSON.stringify(a.fix) === JSON.stringify(b.fix);

export class Book {
  readonly open = new Map<string, Issue>();
  readonly sent = new Map<string, number>();
  readonly watched = new Set<string>();
  private readonly core: Core;
  private readonly mutes = new Map<string, number>();
  private readonly changed: (issue: Issue) => void;
  private readonly muted: (mute: Mute | null, id: string) => void;

  constructor(core: Core, changed: (issue: Issue) => void, muted: (mute: Mute | null, id: string) => void = () => {}) {
    this.core = core;
    this.changed = changed;
    this.muted = muted;
    for (const { name, until } of core.db.all<{ name: string; until: number }>('SELECT name, until FROM alerts_mutes'))
      this.mutes.set(name, until);
    for (const row of core.db.all<Stored>('SELECT * FROM alerts_issues WHERE ended IS NULL')) {
      const issue = this.issueOf(row);
      this.open.set(keyOf(issue.rule, issue.on), issue);
      if (row.sent) this.sent.set(issue.id, row.sent);
      if (row.watched) this.watched.add(issue.id);
    }
  }
  private issueOf(row: Stored): Issue {
    const issue: Issue = {
      ...{
        id: row.id,
        rule: row.rule,
        tone: row.tone,
        title: row.title,
        since: row.since,
        ended: row.ended,
        muted: false,
      },
      ...(row.why && { why: row.why }),
      ...(row.kind && { kind: row.kind }),
      ...(row.target && { on: row.target }),
      ...(row.app && { app: row.app }),
      ...(row.fix && { fix: JSON.parse(row.fix) }),
      ...(row.opens && { opens: row.opens }),
    };
    issue.muted = this.isMuted(issue);
    return issue;
  }
  private save(issue: Issue) {
    const { id, rule, on, kind, app, tone, title, why, fix, opens, since, ended } = issue;
    this.core.db.run(
      `INSERT OR REPLACE INTO alerts_issues (id, rule, target, kind, app, tone, title, why, fix, opens, since, ended, sent, watched)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ...[id, rule, on ?? '', kind ?? null, app ?? null, tone, title, why ?? null, fix ? JSON.stringify(fix) : null],
      ...[opens ?? null, since, ended, this.sent.get(id) ?? null, Number(this.watched.has(id))],
    );
  }
  private freeId(wanted: string | undefined) {
    const taken = wanted && this.core.db.get('SELECT id FROM alerts_issues WHERE id = ?', wanted);
    return wanted && !taken ? wanted : randomUUID();
  }

  raise(draft: Draft, watched = false): Issue {
    const key = keyOf(draft.rule, draft.on);
    const known = this.open.get(key);
    if (known) {
      if (sameText(known, draft)) return known;
      const next: Issue = { ...draft, id: known.id, since: known.since, ended: null, muted: known.muted };
      this.open.set(key, next);
      if (next.title !== known.title || next.tone !== known.tone) this.save(next);
      this.changed(next);
      return next;
    }
    const last = this.core.db.get<Stored>(
      'SELECT * FROM alerts_issues WHERE rule = ? AND target = ? AND ended > ? ORDER BY ended DESC LIMIT 1',
      ...[draft.rule, draft.on ?? '', Date.now() - SAME_AGAIN],
    );
    const issue: Issue = {
      ...draft,
      ...(last ? { id: last.id, since: last.since } : { id: this.freeId(draft.id), since: draft.since ?? Date.now() }),
      ...{ ended: null, muted: false },
    };
    issue.muted = this.isMuted(issue);
    if (last?.sent) this.sent.set(issue.id, last.sent);
    if (watched) this.watched.add(issue.id);
    this.open.set(key, issue);
    this.save(issue);
    this.changed(issue);
    this.core.bus.emit('issue', { issue, fresh: !last });
    return issue;
  }
  end(key: string): Issue | undefined {
    const known = this.open.get(key);
    if (!known) return undefined;
    const issue = { ...known, ended: Date.now() };
    this.open.delete(key);
    this.save(issue);
    this.sent.delete(issue.id);
    this.watched.delete(issue.id);
    this.changed(issue);
    this.core.bus.emit('issue', { issue, fresh: false });
    return issue;
  }
  past({
    since,
    kind,
    on,
    app,
    limit = 100,
  }: {
    since: number;
    kind?: string;
    on?: string;
    app?: string;
    limit?: number;
  }) {
    return this.core.db
      .all<Stored>(
        `SELECT * FROM alerts_issues WHERE ended >= ?1 AND (?2 IS NULL OR kind = ?2) AND (?3 IS NULL OR target = ?3)
         AND (?4 IS NULL OR app = ?4) ORDER BY ended DESC LIMIT ?5`,
        ...[since, kind ?? null, on ?? null, app ?? null, limit],
      )
      .map((row) => ({ ...this.issueOf(row), muted: false }));
  }
  markSent(issue: Issue, time = Date.now()) {
    this.sent.set(issue.id, time);
    this.core.db.run('UPDATE alerts_issues SET sent = ? WHERE id = ?', time, issue.id);
  }

  items(): Mute[] {
    return [...this.mutes].filter(([name]) => isItem(name)).map(([id, until]) => ({ id, until }));
  }
  private unmute(name: string) {
    this.mutes.delete(name);
    this.core.db.run('DELETE FROM alerts_mutes WHERE name = ?', name);
    if (isItem(name)) this.muted(null, name);
  }
  mute(name: string, until: number | null) {
    if (until === null) this.unmute(name);
    else {
      this.mutes.set(name, until);
      this.core.db.run('INSERT OR REPLACE INTO alerts_mutes (name, until) VALUES (?, ?)', name, until);
      if (isItem(name)) this.muted({ id: name, until }, name);
    }
    this.review();
  }
  isMuted({ rule, on, kind, app }: Pick<Issue, 'rule' | 'on' | 'kind' | 'app'>) {
    const now = Date.now();
    const holds = (until: number | null | undefined) => until === FOREVER || (until ?? 0) > now;
    return (
      holds(this.core.settings.get().alerts.muted) ||
      holds(this.mutes.get(keyOf(rule, on))) ||
      holds(this.mutes.get(keyOf(rule))) ||
      holds(this.mutes.get(`${kind}/${on}`)) ||
      (app !== undefined && holds(this.mutes.get(`app/${app}`)))
    );
  }
  review() {
    const now = Date.now();
    for (const [name, until] of this.mutes) if (until !== FOREVER && until <= now) this.unmute(name);
    for (const [key, issue] of this.open) {
      const muted = this.isMuted(issue);
      if (muted === issue.muted) continue;
      const next = { ...issue, muted };
      this.open.set(key, next);
      this.changed(next);
    }
  }
  clean() {
    this.core.db.run('DELETE FROM alerts_issues WHERE ended < ?', Date.now() - KEEP);
  }
}
