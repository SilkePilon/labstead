import type { Task } from '@labstead/protocol';
import type { Db, Migration } from '../core.ts';

export const migrations: Migration[] = [
  {
    id: 'tasks-1',
    sql: `
      CREATE TABLE tasks_list (
        id TEXT PRIMARY KEY,
        started INTEGER NOT NULL,
        ended INTEGER,
        task TEXT NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX tasks_started ON tasks_list (started);
    `,
  },
];

export const createTaskRows = (db: Db) => {
  db.migrate(migrations);
  return {
    save: (task: Task) =>
      db.run(
        'INSERT OR REPLACE INTO tasks_list (id, started, ended, task) VALUES (?, ?, ?, ?)',
        task.id,
        task.started,
        task.ended,
        JSON.stringify(task),
      ),
    recent: (limit: number): Task[] =>
      db
        .all<{ task: string }>('SELECT task FROM tasks_list ORDER BY started DESC LIMIT ?', limit)
        .map(({ task }) => JSON.parse(task) as Task)
        .reverse(),
    open: (): Task[] =>
      db
        .all<{ task: string }>('SELECT task FROM tasks_list WHERE ended IS NULL')
        .map(({ task }) => JSON.parse(task) as Task),
    get(id: string): Task | undefined {
      const row = db.get<{ task: string }>('SELECT task FROM tasks_list WHERE id = ?', id);
      return row && (JSON.parse(row.task) as Task);
    },
    prune: (before: number) => db.run('DELETE FROM tasks_list WHERE ended IS NOT NULL AND ended < ?', before),
  };
};
export type TaskRows = ReturnType<typeof createTaskRows>;
