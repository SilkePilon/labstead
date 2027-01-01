import { randomUUID } from 'node:crypto';
import type { CallInput, MadeWidget } from '@labstead/protocol';
import { faultsOf } from '@labstead/sdk/recipe';
import type { Core, Who } from '../core.ts';
import { Problem } from '../problem.ts';
import { checkFor } from './recipes.ts';
import { createSight } from './tools/sight.ts';

const MOST = 200;
interface Row {
  id: string;
  recipe: string;
  by: string;
  talk: string;
  time: number;
}
const madeOf = (row: Row): MadeWidget => ({ ...row, recipe: JSON.parse(row.recipe), talk: JSON.parse(row.talk) });

export const createMade = (core: Core, nameOfBrain: () => Promise<string | null>) => {
  const { db } = core;
  const list = () => db.all<Row>('SELECT * FROM assistant_made ORDER BY time').map(madeOf);
  core.live.source('made', list);
  core.live.shape('made', (who, made) => (who.me.apps === null ? made : { ...made, talk: [] }));
  return {
    list,
    async keep({ id, recipe, talk = [] }: CallInput<'assistant.keep'>, who: Who): Promise<MadeWidget> {
      const { recipe: clean, checks } = checkFor(createSight(core, who.me), recipe);
      const faults = faultsOf(checks);
      if (faults.length) throw new Problem(422, 'recipe', faults.join('. '));
      const old = id ? db.get<Row>('SELECT * FROM assistant_made WHERE id = ?', id) : undefined;
      if (id && !old) throw new Problem(404, 'widget', 'This widget does not exist anymore');
      if (!old && (db.get<{ count: number }>('SELECT count(*) AS count FROM assistant_made')?.count ?? 0) >= MOST) {
        throw new Problem(409, 'full', `There are ${MOST} own widgets already. Delete one first`);
      }
      const made: MadeWidget = {
        id: old?.id ?? randomUUID(),
        recipe: clean,
        by: old?.by ?? (talk.length ? await nameOfBrain() : null) ?? who.me.name,
        time: old?.time ?? Date.now(),
        talk: talk.slice(-30),
      };
      db.run(
        'INSERT INTO assistant_made (id, recipe, by, talk, time) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET recipe = excluded.recipe, talk = excluded.talk',
        made.id,
        JSON.stringify(made.recipe),
        made.by,
        JSON.stringify(made.talk),
        made.time,
      );
      core.live.put('made', [made]);
      return made;
    },
    drop(id: string) {
      if (db.run('DELETE FROM assistant_made WHERE id = ?', id).changes) core.live.put('made', [], [id]);
    },
  };
};
