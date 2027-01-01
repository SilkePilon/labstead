import type { ActionEntry, Issue, Me, PluginEntry, QuestionEntry } from '@labstead/protocol';
import { type Item, type Kind, labelOf, type Permission, type Rule } from '@labstead/sdk';
import type { Core } from '../../core.ts';
import { siteActions } from './site-actions.ts';

export interface Ability extends ActionEntry {
  call: string;
  plugin?: string;
}
export interface Query extends QuestionEntry {
  call: string;
  plugin: string;
}
export type Sight = ReturnType<typeof createSight>;

const order: readonly Rule[] = ['block', 'ask', 'allow'];
export const stricter = (...rules: Rule[]): Rule => order[Math.min(...rules.map((rule) => order.indexOf(rule)))]!;
export const appOf = (item: Item | undefined) => (item?.kind === 'app' ? item.id : item?.app);

export const fitsWhen = (action: ActionEntry, item: Item) =>
  Object.entries(action.when ?? {}).every(([field, values]) =>
    values.includes((item as unknown as Record<string, unknown>)[field] ?? null),
  );

const plain = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const words = (text: string) =>
  plain(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
const score = (wanted: string[], text: string) => {
  const own = words(text);
  let points = 0;
  for (const word of wanted) {
    if (own.includes(word)) points += 3;
    else if (own.some((one) => one.startsWith(word) || (one.length > 3 && word.startsWith(one)))) points += 2;
    else if (word.length > 2 && plain(text).includes(word)) points += 1;
  }
  return points;
};

export const createSight = (core: Core, me: Me, limit: (permission: Permission) => Rule = () => 'allow') => {
  const agent = me.kind === 'agent';
  const entries = (): PluginEntry[] => {
    const on = new Set(
      core.plugins
        .connections()
        .filter((one) => one.state !== 'off')
        .map((one) => one.plugin),
    );
    return [...on].flatMap((id) => core.plugins.loaded(id)?.entry ?? []);
  };
  const may = (permission: Permission, app?: string): Rule => {
    const rule = stricter(core.access.rule(me, permission, app), limit(permission));
    return agent && rule === 'ask' ? 'block' : rule;
  };
  const sees = (item: Item) => core.access.sees(me, item);
  const items = (kind: string): Item[] => core.items.all(kind).filter(sees);
  const kindOf = (id: string): Kind | undefined => kinds().find((kind) => kind.id === id);

  let listed: Kind[] | undefined;
  const kinds = (): Kind[] => {
    if (listed) return listed;
    const given = new Set(entries().flatMap((entry) => [...entry.provides, ...entry.details]));
    const narrow = me.apps !== null;
    listed = core.items
      .kinds()
      .filter(
        (kind) => items(kind.id).length > 0 || (given.has(kind.id) && !narrow && core.access.seesKind(me, kind.id)),
      )
      .sort((a, b) => a.id.localeCompare(b.id));
    return listed;
  };

  const ruleFor = (action: Pick<Ability, 'permission' | 'id' | 'plugin' | 'rule'>, app?: string): Rule => {
    const own = may(action.permission, app);
    if (!action.plugin) return action.rule === 'block' ? 'block' : own;
    const right = core.plugins.state(action.plugin)?.rights[action.id] ?? action.rule;
    if (right === 'block' || own === 'block') return 'block';
    if (agent) return core.plugins.chosen(action.plugin, action.id) === 'ask' ? 'block' : own;
    return stricter(own, right);
  };
  const builtIn = (kind?: string): Ability[] =>
    [...siteActions, ...core.tasks.offers()]
      .filter((action) => kind === undefined || action.on === kind)
      .map((action) => ({ ...action, call: action.id }));
  const abilities = (): Ability[] => {
    const found = new Map<string, Ability>();
    for (const action of builtIn()) found.set(`${action.on} ${action.id}`, action);
    for (const entry of entries()) {
      for (const action of entry.actions) {
        const key = `${action.on ?? entry.id} ${action.id}`;
        if (found.has(key)) continue;
        found.set(key, { ...action, plugin: entry.id, call: action.on ? action.id : `${entry.id}.${action.id}` });
      }
    }
    const known = new Set(kinds().map((kind) => kind.id));
    return [...found.values()].filter(
      (action) =>
        (!action.on || known.has(action.on) || action.on === 'issue') && ruleFor(action, me.apps?.[0]) !== 'block',
    );
  };
  const abilitiesOf = (item: Item): Ability[] => {
    const own = item.from.flatMap(({ plugin, connection }) => {
      const view = core.items.view(item.kind, item.id, connection) ?? item;
      return (core.plugins.loaded(plugin)?.entry.actions ?? [])
        .filter((action) => action.on === item.kind && !view.cannot?.includes(action.id) && fitsWhen(action, view))
        .map((action): Ability => ({ ...action, plugin, call: action.id }));
    });
    const seen = new Set<string>();
    return [...builtIn(item.kind).filter((action) => fitsWhen(action, item)), ...own].filter((action) => {
      if (seen.has(action.id) || ruleFor(action, appOf(item)) === 'block') return false;
      seen.add(action.id);
      return true;
    });
  };
  const queries = (): Query[] =>
    entries().flatMap((entry) =>
      entry.questions
        .filter((question) => !question.on || kindOf(question.on))
        .map((question) => ({ ...question, plugin: entry.id, call: `${entry.id}.${question.id}` })),
    );

  const pick = (kind: string, id: string): Item | undefined => {
    const exact = core.items.one(kind, id);
    if (exact) return sees(exact) ? exact : undefined;
    const wanted = plain(id.trim());
    const all = items(kind);
    return all.find((item) => plain(item.name) === wanted) ?? all.find((item) => plain(item.id) === wanted);
  };
  const nameOf = (kind: string, id: string) => {
    const item = core.items.one(kind, id);
    return item && sees(item) ? item.name : undefined;
  };
  const hides = (kind: string, id: string) => {
    const item = core.items.one(kind, id);
    return item ? !sees(item) : false;
  };
  const issues = (): Issue[] =>
    core.alerts.open().filter((issue) => {
      if (issue.kind && issue.on) {
        const item = core.items.one(issue.kind, issue.on);
        if (item) return sees(item);
      }
      if (issue.kind && !core.access.seesKind(me, issue.kind)) return false;
      return me.apps === null || (issue.app !== undefined && me.apps.includes(issue.app));
    });

  const search = (text: string, most = 12) => {
    const wanted = words(text).filter((word) => word.length > 1);
    const rank = <T>(list: T[], read: (one: T) => string) =>
      list
        .map((one) => ({ one, points: score(wanted, read(one)) }))
        .filter(({ points }) => points > 0)
        .sort((a, b) => b.points - a.points)
        .slice(0, most)
        .map(({ one }) => one);
    const all = kinds();
    return {
      items: rank(
        all.flatMap((kind) => items(kind.id)),
        (item) => `${item.name} ${item.id}`,
      ),
      kinds: rank(all, (kind) => {
        const fields = Object.entries(kind.fields).filter(([, field]) => !field.hidden);
        return `${kind.id} ${kind.name} ${kind.plural} ${kind.what} ${fields.map(([key, field]) => `${key} ${labelOf(key, field)} ${field.what ?? ''}`).join(' ')}`;
      }),
      actions: rank(abilities(), (action) => `${action.name} ${action.id} ${action.what ?? ''} ${action.on ?? ''}`),
      questions: rank(queries(), (question) => `${question.id} ${question.what} ${question.on ?? ''}`),
    };
  };

  return {
    me,
    may,
    sees,
    items,
    kinds,
    kindOf,
    builtIn,
    abilities,
    abilitiesOf,
    ruleFor,
    queries,
    pick,
    nameOf,
    hides,
    issues,
    search,
    entries,
  };
};
