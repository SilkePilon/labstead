import type { Item } from '@labstead/sdk';
import { z } from 'zod';
import { distance, moment } from './clock.ts';
import { periodOf } from './history.ts';
import { needItem } from './read.ts';
import { person } from './show.ts';
import { appOf } from './sight.ts';
import { fit, many, oneLine, redact } from './text.ts';
import { skill } from './types.ts';

interface Line {
  time: number;
  text: string;
}
type Loose = Item & Record<string, unknown>;
const text = (value: unknown, most = 140) => (typeof value === 'string' ? oneLine(redact(value), most) : '');

export const listChanges = skill({
  name: 'list_changes',
  title: 'List changes',
  what: 'What changed, newest first: commits, installed updates, changed settings, restarts, crashes, outages and everything done here by people, automations and agents. Compare the moment of a problem with the changes just before it.',
  input: z.object({
    app: z.string().max(300).optional().describe('Id or name of an app. Leave out for everything'),
    period: z.string().max(10).optional().describe('Default 7d'),
  }),
  step: () => ({ icon: 'commit', busy: 'Reading changes…', done: 'Read the changes' }),
  run({ app, period = '7d' }, { core, sight }) {
    const now = Date.now();
    const from = now - periodOf(period);
    const target = app ? needItem(sight, 'app', app) : undefined;
    const mine = (item: Item) => !target || appOf(item) === target.id;
    const where = (item: Item) => (target || !item.app ? '' : ` [app ${person(item.app, 'app', sight) ?? ''}]`);
    const lines: Line[] = [];
    const add = (time: unknown, words: string) => {
      if (typeof time === 'number' && time >= from && time <= now) lines.push({ time, text: words });
    };
    for (const item of sight.items('change').filter(mine) as Loose[]) {
      const versions = item.before || item.after ? `, ${text(item.before) || '?'} to ${text(item.after) || '?'}` : '';
      add(
        item.at,
        `change: ${text(item.name)}${versions}${item.author ? `, by ${text(item.author, 60)}` : ''}${where(item)}`,
      );
    }
    for (const item of sight.items('event').filter(mine) as Loose[]) {
      add(
        item.at,
        `${text(item.type) || 'event'}: ${text(item.name)}${item.reason ? `, ${text(item.reason)}` : ''}${where(item)}`,
      );
    }
    for (const item of sight.items('update').filter(mine) as Loose[]) {
      add(item.installedAt, `update installed: ${text(item.name)} ${text(item.installed)}${where(item)}`);
    }
    const shown = new Set(sight.items('change').map((item) => item.id));
    for (const record of core.changes.list({ since: from, ...(target ? { app: target.id } : {}) })) {
      if (shown.has(record.id) || !record.apps.every((id) => sight.pick('app', id))) continue;
      add(
        record.ended ?? record.started,
        `change here: ${text(record.title)}, ${record.state}, by ${text(record.by.name, 60)}${record.fault ? `, ${text(record.fault)}` : ''}`,
      );
    }
    for (const task of core.tasks.list()) {
      if (task.kind === 'scan' || task.kind === 'assistant' || task.kind === 'change' || !task.on) continue;
      const item = core.items.one(task.on.kind, task.on.id);
      if (!item || !sight.sees(item) || !mine(item)) continue;
      add(
        task.ended ?? task.started,
        `done here: ${text(task.what)}, ${task.state}, by ${text(task.by.name, 60)}${task.fault ? `, ${text(task.fault)}` : ''}`,
      );
    }
    lines.sort((a, b) => b.time - a.time);
    const settings = core.settings.get();
    const about = target ? ` of ${target.name}` : '';
    if (!lines.length) return { text: `No known changes${about} in the last ${period}.`, done: 'Found no changes' };
    const kept = lines.slice(0, 60);
    const fitted = fit(
      kept.map((line) => `- ${moment(line.time, settings)} (${distance(line.time, now)}): ${line.text}`),
    );
    const shownCount = kept.length - fitted.cut;
    return {
      text: `${many(lines.length, 'change')}${about} in the last ${period}${shownCount < lines.length ? `, newest ${shownCount} shown` : ''}\n${fitted.text}`,
      done: `Read ${many(lines.length, 'change')}`,
      foreign: true,
    };
  },
});
