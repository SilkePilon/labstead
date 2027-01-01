import type { Me, Task } from '@labstead/protocol';
import type { Item, Json, Rule } from '@labstead/sdk';
import type { Core, Tasks } from '../core.ts';
import { stricter } from '../plugins/rights.ts';
import { readEvery } from '../plugins/time.ts';
import { Problem } from '../problem.ts';
import { cleanInput, hideSecrets } from './input.ts';
import { appOf } from './item.ts';
import { type OwnActions, ownPlugin } from './own.ts';
import type { Finder } from './source.ts';
import type { Work } from './work.ts';

const ACTION_MS = 2 * 60_000;
const LONGEST_MS = 6 * 3_600_000;
const LATER = [3_000, 10_000];
const together: Record<string, string[]> = { app: ['app', 'part'], part: ['part', 'app'] };

export function decide(access: Rule, plugin: Rule, me: Me, chosen?: Rule): Rule {
  const rule = stricter(access, plugin);
  if (rule !== 'ask' || access !== 'allow' || me.person) return rule;
  const answersItself = me.kind === 'user' || (me.kind === 'agent' && chosen !== 'ask');
  return answersItself ? 'allow' : rule;
}

const refusal = (core: Core, me: Me) =>
  core.config.readOnly && me.level === 'owner'
    ? new Problem(403, 'readonly', 'Read-only mode is on')
    : new Problem(403, 'blocked', `${me.name} is not allowed to do this`);

export const createAct = (core: Core, work: Work, finder: Finder, own: OwnActions): Tasks['act'] => {
  function refresh(connection: string, item: Item | undefined, final: boolean): void {
    if (!item) {
      core.plugins.refresh(connection, { final });
      return;
    }
    for (const kind of together[item.kind] ?? [item.kind]) {
      core.plugins.refresh(connection, { kind, final });
      for (const other of item.from)
        if (other.connection !== connection) core.plugins.refresh(other.connection, { kind });
    }
  }

  return async ({ action, kind, id, input: given, approval }, { me }) => {
    const target = { kind, id };
    const found = finder.action(action, target, me);
    const { plugin, entry, item } = found;
    const app = appOf(item);
    const what = entry.name;
    const on = item && { kind: item.kind, id: item.id, name: item.name };
    const rights = core.plugins.state(plugin.id)?.rights[entry.id] ?? entry.rule;
    const rule = decide(
      core.access.rule(me, entry.permission, app),
      rights,
      me,
      core.plugins.chosen(plugin.id, entry.id),
    );
    if (rule === 'block') {
      core.audit.add({ who: me, what, ...(on ? { on } : {}), result: 'blocked' });
      throw refusal(core, me);
    }
    const fields = entry.input ?? {};
    const input = cleanInput(fields, given);
    finder.localInput(fields, input, found.connection, me);
    const name = `${plugin.id}.${entry.id}`;
    const shown = hideSecrets(fields, input);
    const same = (task: Task) =>
      task.action === name &&
      task.on?.kind === on?.kind &&
      task.on?.id === on?.id &&
      JSON.stringify(task.input ?? {}) === JSON.stringify(shown);
    const running = work.find(same);
    if (running) return structuredClone(running);

    const limit = core.plugins.loaded(plugin.id)?.plugin.actions?.[entry.id]?.timeout;
    const timeoutMs = Math.min(LONGEST_MS, limit === undefined ? ACTION_MS : readEvery(limit, ACTION_MS));
    return work.start({
      ...{
        what,
        kind: 'action',
        by: me,
        action: name,
        plugin: plugin.id,
        input: shown,
        timeoutMs,
        permission: entry.permission,
      },
      ...(on ? { on } : {}),
      approval: rule === 'ask' || approval === true,
      async run(task) {
        const now = finder.action(name, target, me);
        if (core.access.rule(me, entry.permission, appOf(now.item)) === 'block') throw refusal(core, me);
        const { connection } = now;
        const args = {
          ...(now.item ? { item: now.item } : {}),
          input: finder.localInput(fields, input, connection, me),
        };
        const actor = { me, task: task.id, signal: task.signal, step: task.step, note: task.note };
        if (plugin.id === ownPlugin.id && now.item)
          return own.find(now.item.kind, entry.id)!.run({ item: now.item, input: args.input }, actor);
        const path = ['actions', entry.id, 'run'];
        try {
          const result = await core.plugins.call<Json>(connection, path, args as unknown as Json, actor, { timeoutMs });
          refresh(connection, now.item, true);
          return result;
        } finally {
          for (const wait of LATER) setTimeout(() => refresh(connection, now.item, true), wait).unref();
        }
      },
    });
  };
};
