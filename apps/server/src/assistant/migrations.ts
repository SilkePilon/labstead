import type { Migration } from '../core.ts';

export const migrations: Migration[] = [
  {
    id: 'assistant-1',
    sql: `
      CREATE TABLE assistant_talks (
        id TEXT PRIMARY KEY,
        by TEXT NOT NULL,
        title TEXT NOT NULL,
        time INTEGER NOT NULL,
        widgets TEXT NOT NULL DEFAULT '[]'
      ) WITHOUT ROWID;
      CREATE INDEX assistant_talks_by ON assistant_talks (by, time);
      CREATE TABLE assistant_turns (
        id TEXT PRIMARY KEY,
        talk TEXT NOT NULL REFERENCES assistant_talks (id) ON DELETE CASCADE,
        place INTEGER NOT NULL,
        from_who TEXT NOT NULL,
        parts TEXT NOT NULL,
        messages TEXT NOT NULL DEFAULT '[]',
        state TEXT NOT NULL,
        fault TEXT,
        model TEXT,
        brain TEXT,
        time INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX assistant_turns_talk ON assistant_turns (talk, place);
      CREATE TABLE assistant_waits (
        task TEXT PRIMARY KEY,
        turn TEXT NOT NULL REFERENCES assistant_turns (id) ON DELETE CASCADE,
        outcome TEXT
      ) WITHOUT ROWID;
      CREATE INDEX assistant_waits_turn ON assistant_waits (turn);
      CREATE TABLE assistant_usage (
        month TEXT NOT NULL,
        connection TEXT NOT NULL,
        model TEXT NOT NULL,
        answers INTEGER NOT NULL,
        input INTEGER NOT NULL,
        cached INTEGER NOT NULL,
        output INTEGER NOT NULL,
        cost REAL NOT NULL,
        exact INTEGER NOT NULL,
        PRIMARY KEY (month, connection, model)
      ) WITHOUT ROWID;
      CREATE TABLE assistant_made (
        id TEXT PRIMARY KEY,
        recipe TEXT NOT NULL,
        by TEXT NOT NULL,
        talk TEXT NOT NULL,
        time INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE TABLE assistant_reports (
        id TEXT PRIMARY KEY,
        issue TEXT NOT NULL,
        rule TEXT NOT NULL,
        target TEXT NOT NULL,
        title TEXT NOT NULL,
        text TEXT NOT NULL,
        parts TEXT NOT NULL,
        state TEXT NOT NULL,
        task TEXT,
        time INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX assistant_reports_time ON assistant_reports (time);
    `,
  },
];
