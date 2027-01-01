import { randomUUID } from 'node:crypto';
import type { Talk, TalkHead, TalkPart, TalkTurn, WidgetOffer } from '@labstead/protocol';
import type { ModelMessage } from 'ai';
import type { Core } from '../core.ts';
import { Problem } from '../problem.ts';
import { oneLine } from './tools/text.ts';

const MOST_TALKS = 100;
const MOST_TURNS = 24;
const MOST_HISTORY = 80_000;
interface TalkRow {
  id: string;
  by: string;
  title: string;
  time: number;
  widgets: string;
}
interface TurnRow {
  id: string;
  talk: string;
  place: number;
  from_who: TalkTurn['from'];
  parts: string;
  messages: string;
  state: TalkTurn['state'];
  fault: string | null;
  model: string | null;
  brain: string | null;
  time: number;
}
export interface Wait {
  task: string;
  turn: string;
  outcome: string | null;
}
const turnOf = (row: TurnRow): TalkTurn => ({
  id: row.id,
  from: row.from_who,
  parts: JSON.parse(row.parts) as TalkPart[],
  time: row.time,
  state: row.state,
  ...(row.model ? { model: JSON.parse(row.model) } : {}),
  ...(row.fault ? { fault: row.fault } : {}),
});
const sizeOf = (messages: ModelMessage[]) => JSON.stringify(messages).length;

export const createTalks = (core: Core) => {
  const { db } = core;
  const gone = () => new Problem(404, 'talk', 'This chat does not exist anymore');
  const row = (id: string, by: string) => {
    const found = db.get<TalkRow>('SELECT * FROM assistant_talks WHERE id = ?', id);
    if (!found || found.by !== by) throw gone();
    return found;
  };
  const stateOf = (id: string): TalkHead['state'] => {
    const state = db.get<{ state: string }>(
      'SELECT state FROM assistant_turns WHERE talk = ? ORDER BY place DESC LIMIT 1',
      id,
    )?.state;
    return state === 'streaming' || state === 'approval' ? state : 'done';
  };
  const headOf = ({ id, title, time, by }: TalkRow): TalkHead => ({ id, title, time, by, state: stateOf(id) });
  const talks = {
    heads: (by: string): TalkHead[] =>
      db.all<TalkRow>('SELECT * FROM assistant_talks WHERE by = ? ORDER BY time DESC LIMIT 50', by).map(headOf),
    head: (id: string): TalkHead | undefined => {
      const found = db.get<TalkRow>('SELECT * FROM assistant_talks WHERE id = ?', id);
      return found && headOf(found);
    },
    read(id: string, by: string): Talk {
      const head = headOf(row(id, by));
      const turns = db.all<TurnRow>('SELECT * FROM assistant_turns WHERE talk = ? ORDER BY place', id);
      return { ...head, turns: turns.map(turnOf) };
    },
    widgets: (id: string) =>
      JSON.parse(db.get<TalkRow>('SELECT * FROM assistant_talks WHERE id = ?', id)?.widgets ?? '[]') as WidgetOffer[],
    open(id: string | undefined, by: string, question: string, widgets: WidgetOffer[]): string {
      const time = Date.now();
      if (id) {
        row(id, by);
        db.run('UPDATE assistant_talks SET time = ?, widgets = ? WHERE id = ?', time, JSON.stringify(widgets), id);
        return id;
      }
      const fresh = randomUUID();
      db.run(
        'INSERT INTO assistant_talks (id, by, title, time, widgets) VALUES (?, ?, ?, ?, ?)',
        fresh,
        by,
        oneLine(question, 160),
        time,
        JSON.stringify(widgets),
      );
      db.run(
        'DELETE FROM assistant_talks WHERE by = ? AND id NOT IN (SELECT id FROM assistant_talks WHERE by = ? ORDER BY time DESC LIMIT ?)',
        by,
        by,
        MOST_TALKS,
      );
      return fresh;
    },
    add(
      talk: string,
      from: TalkTurn['from'],
      turn: Pick<TalkTurn, 'parts' | 'state' | 'model'>,
      messages: ModelMessage[],
      brain: string,
    ) {
      const id = randomUUID();
      const place =
        (db.get<{ place: number | null }>('SELECT max(place) AS place FROM assistant_turns WHERE talk = ?', talk)
          ?.place ?? 0) + 1;
      db.run(
        'INSERT INTO assistant_turns (id, talk, place, from_who, parts, messages, state, model, brain, time) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id,
        talk,
        place,
        from,
        JSON.stringify(turn.parts),
        JSON.stringify(messages),
        turn.state,
        turn.model ? JSON.stringify(turn.model) : null,
        brain,
        Date.now(),
      );
      return id;
    },
    save(
      turn: string,
      change: { parts: TalkPart[]; state: TalkTurn['state']; fault?: string; messages: ModelMessage[] },
    ) {
      db.run(
        'UPDATE assistant_turns SET parts = ?, state = ?, fault = ?, messages = ? WHERE id = ?',
        JSON.stringify(change.parts),
        change.state,
        change.fault ?? null,
        JSON.stringify(change.messages),
        turn,
      );
    },
    turn(id: string) {
      const found = db.get<TurnRow>('SELECT * FROM assistant_turns WHERE id = ?', id);
      return (
        found && {
          ...turnOf(found),
          talk: found.talk,
          brain: found.brain,
          messages: JSON.parse(found.messages) as ModelMessage[],
        }
      );
    },
    asked(talk: string): string {
      const rows = db.all<TurnRow>(
        "SELECT * FROM assistant_turns WHERE talk = ? AND from_who = 'user' ORDER BY place DESC LIMIT 3",
        talk,
      );
      return rows
        .flatMap((one) => turnOf(one).parts)
        .map((part) => (part.type === 'text' ? part.text : ''))
        .join('\n');
    },
    history(talk: string, before?: string): ModelMessage[] {
      const rows = db
        .all<TurnRow>('SELECT * FROM assistant_turns WHERE talk = ? ORDER BY place DESC LIMIT ?', talk, MOST_TURNS)
        .filter((one) => one.id !== before);
      const kept: ModelMessage[][] = [];
      let size = 0;
      for (const one of rows) {
        const messages = JSON.parse(one.messages) as ModelMessage[];
        size += sizeOf(messages);
        if (size > MOST_HISTORY && kept.length) break;
        kept.unshift(messages);
      }
      while (kept.length && kept[0]![0]?.role !== 'user') kept.shift();
      return kept.flat();
    },
    forget(id: string, by: string) {
      row(id, by);
      db.run('DELETE FROM assistant_talks WHERE id = ?', id);
    },
    wait: (task: string, turn: string) =>
      db.run('INSERT OR IGNORE INTO assistant_waits (task, turn) VALUES (?, ?)', task, turn),
    waiting: (task: string) => db.get<Wait>('SELECT * FROM assistant_waits WHERE task = ?', task),
    waits: (turn?: string) =>
      turn
        ? db.all<Wait>('SELECT * FROM assistant_waits WHERE turn = ?', turn)
        : db.all<Wait>('SELECT * FROM assistant_waits WHERE outcome IS NULL'),
    settle: (task: string, outcome: string) =>
      db.run('UPDATE assistant_waits SET outcome = ? WHERE task = ?', outcome, task),
    clear: (turn: string) => db.run('DELETE FROM assistant_waits WHERE turn = ?', turn),
    mend() {
      db.run(
        "UPDATE assistant_turns SET state = 'failed', fault = 'The site was restarted during this answer.' WHERE state = 'streaming'",
      );
    },
  };
  return talks;
};
export type Talks = ReturnType<typeof createTalks>;
