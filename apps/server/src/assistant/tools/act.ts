import type { Item } from '@labstead/sdk';
import { z } from 'zod';
import { type Deed, perform } from './perform.ts';
import { needItem } from './read.ts';
import { inputsOf } from './show.ts';
import { type Ability, appOf, fitsWhen } from './sight.ts';
import { siteAction } from './site-actions.ts';
import { oneLine } from './text.ts';
import { type Hand, Refusal, skill } from './types.ts';

const pickAbility = (hand: Hand, name: string, item: Item | undefined): Ability => {
  const wanted = name.trim();
  const same = (one: Ability) =>
    one.call === wanted || one.id === wanted || one.name.toLowerCase() === wanted.toLowerCase();
  const list = item ? hand.sight.abilitiesOf(item) : hand.sight.abilities().filter((one) => !one.on);
  const found = list.find(same);
  if (found) return found;
  const where = item ? ` for ${item.kind} ${item.id} now` : ' without a target';
  const known = list.map((one) => one.call);
  throw new Refusal(`There is no action "${oneLine(wanted, 60)}"${where}. Possible: ${known.join(', ') || 'none'}`);
};

const modes: Record<Hand['from'], string> = {
  chat: 'When approval is needed, a card with a button appears next to the answer and the action waits.',
  report: 'Every action waits for the approval of a person.',
  agent: 'Runs at once and returns the result.',
};
export const runAction = skill({
  name: 'run_action',
  title: 'Run an action',
  what: ({ from }) =>
    `Runs one action, such as restart, on one item. ${modes[from]} Only use it for what the user asked for, or as the clear solution of the problem they asked about. read_item lists the possible actions of an item with their input.`,
  input: z.object({
    action: z.string().max(160).describe('Id of the action, such as restart'),
    kind: z.string().max(80).optional().describe('Kind of the target'),
    id: z.string().max(300).optional().describe('Id or exact name of the target'),
    input: z.record(z.string(), z.unknown()).optional().describe('Only when the action has input'),
  }),
  writes: true,
  offered: ({ sight, from, core, acts }) =>
    sight.abilities().length > 0 ||
    (from === 'chat' && core.access.rule(acts.me, 'restart', acts.me.apps?.[0]) === 'allow'),
  step: () => ({ icon: 'play', busy: 'Preparing the action…', done: 'Prepared the action' }),
  run({ action, kind, id, input = {} }, hand) {
    const { core, sight, who, acts } = hand;
    const issue = kind === 'issue' && id ? sight.issues().find((one) => one.id === id) : undefined;
    if (issue && action === 'mute') {
      const mute = siteAction('issue', 'mute')!;
      return perform(hand, {
        label: `Mute ${oneLine(issue.title, 80)}`,
        permission: mute.permission,
        rule: sight.may(mute.permission, issue.app),
        action: 'mute',
        input,
        ...(issue.app ? { app: issue.app } : {}),
        start: (approval) =>
          core.tasks.start({
            what: `Mute ${oneLine(issue.title, 80)}`,
            kind: 'action',
            by: who.me,
            action: 'mute',
            input,
            approval,
            permission: mute.permission,
            run: () => mute.perform(core, issue.id, input, acts),
          }),
      });
    }
    if (id && !kind) {
      const hits = sight
        .search(id, 4)
        .items.filter((item) => item.id === id || item.name.toLowerCase() === id.toLowerCase());
      if (hits.length !== 1) throw new Refusal('Give the kind of the target too');
      kind = hits[0]!.kind;
    }
    const item = id ? needItem(sight, kind!, id) : undefined;
    const ability = chatAbility(hand, action, item) ?? pickAbility(hand, action, item);
    const missing = Object.entries(ability.input ?? {}).some(
      ([name, field]) => !field.optional && field.default === undefined && input[name] === undefined,
    );
    if (missing) throw new Refusal(`${ability.call} needs input: ${inputsOf(ability.input)}`);
    const app = appOf(item);
    const on = item && { kind: item.kind, id: item.id, name: item.name };
    const own = item && !ability.plugin ? siteAction(item.kind, ability.id) : undefined;
    const label = labelOf(ability, item);
    const deed: Deed = {
      label,
      permission: ability.permission,
      rule: sight.ruleFor(ability, app),
      action: ability.call,
      input,
      ...(app ? { app } : {}),
      ...(item ? { item, on } : {}),
      start: (approval) =>
        own && item
          ? core.tasks.start({
              what: label,
              kind: 'action',
              by: who.me,
              on,
              action: own.id,
              input,
              approval,
              permission: own.permission,
              run: () => own.perform(core, item.id, input, acts),
            })
          : core.tasks.act(
              { action: ability.call, input, approval, ...(item ? { kind: item.kind, id: item.id } : {}) },
              who,
            ),
    };
    return perform(hand, deed);
  },
});

const labelOf = (ability: Ability, item: Item | undefined) =>
  item && !ability.name.toLowerCase().includes(item.name.toLowerCase()) ? `${ability.name} ${item.name}` : ability.name;

function chatAbility(hand: Hand, name: string, item: Item | undefined): Ability | undefined {
  if (hand.from !== 'chat' || !item) return undefined;
  if (hand.sight.abilitiesOf(item).some((one) => one.call === name)) return undefined;
  const site = hand.sight.builtIn(item.kind).find((one) => one.id === name && fitsWhen(one, item));
  if (site && hand.core.access.rule(hand.acts.me, site.permission, appOf(item)) === 'allow') return site;
  for (const { plugin, connection } of item.from) {
    const action = hand.core.plugins
      .loaded(plugin)
      ?.entry.actions.find((one) => one.on === item.kind && one.id === name);
    const view = hand.core.items.view(item.kind, item.id, connection) ?? item;
    if (!action || !fitsWhen(action, view) || view.cannot?.includes(name)) continue;
    if (hand.core.access.rule(hand.acts.me, action.permission, appOf(item)) !== 'allow') continue;
    return { ...action, plugin, call: action.id };
  }
  return undefined;
}
