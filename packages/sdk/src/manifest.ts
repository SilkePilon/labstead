import type { FieldInfo, Fields } from './fields.ts';
import { type ActionInfo, type Group, type Kind, permissionsOf, type Watchdog } from './kind.ts';
import { standardKinds } from './kinds/index.ts';
import type { Ability } from './lab.ts';
import type { ActionPermission, Permission, Rule } from './permissions.ts';
import type { Action, AssistantApi, Guide, Page, Plugin, PluginGroup, PluginWidget, PullName, Via } from './plugin.ts';

export interface KindEntry {
  id: string;
  name: string;
  plural: string;
  what: string;
  icon: string;
  group: Group;
  fields: Record<string, FieldInfo>;
  state?: string;
  facts?: string[];
  single?: boolean;
  permission: Permission[];
  own?: string;
}
export interface ActionEntry {
  id: string;
  name: string;
  what?: string;
  icon?: string;
  on?: string;
  permission: Permission;
  rule: Rule;
  when?: Record<string, unknown[]>;
  input?: Record<string, FieldInfo>;
  confirm?: string;
  busy?: string;
  done?: string;
  strong?: boolean;
}
export interface QuestionEntry {
  id: string;
  what: string;
  on?: string;
  input?: Record<string, FieldInfo>;
  output: Record<string, FieldInfo>;
  list: boolean;
}
export interface ConnectEntry {
  via: Via;
  fields: Record<string, FieldInfo>;
  signIn: boolean;
  optional: boolean;
  guide?: Guide;
}
export interface CollectorEntry {
  id: string;
  every: string;
  setting?: string;
}
export interface PluginEntry {
  id: string;
  name: string;
  what: string;
  about: string;
  group: PluginGroup;
  logo?: string;
  icon?: string;
  version: string;
  from: 'labstead' | 'community' | 'own';
  readme?: string;
  needs?: string;
  standard?: boolean;
  hidden?: boolean;
  popular?: number;
  reach: string[];
  sees: string[];
  provides: string[];
  details: string[];
  kinds: KindEntry[];
  abilities: Partial<Record<Ability, string[]>>;
  connect: ConnectEntry | null;
  settings: Record<string, FieldInfo>;
  collectors: CollectorEntry[];
  actions: ActionEntry[];
  questions: QuestionEntry[];
  alerts: (Watchdog & { id: string; on: string })[];
  widgets: PluginWidget[];
  pages: Page[];
  notifies: boolean;
  pulls?: PullName;
  assistant: AssistantApi | null;
}

export interface EntryFacts {
  from: PluginEntry['from'];
  version: string;
  readme?: string;
}

const careful: ReadonlySet<ActionPermission> = new Set([
  'updates',
  'install',
  'change',
  'machines',
  'delete',
  'shell',
  'secrets',
]);
export const defaultRule = (permission: ActionPermission): Rule => (careful.has(permission) ? 'ask' : 'allow');

export const isStandard = (kind: Pick<Kind, 'id'>) => Object.hasOwn(standardKinds, kind.id);

const list = <T, R>(record: Record<string, T> | undefined, make: (id: string, value: T) => R) =>
  Object.entries(record ?? {}).map(([id, value]) => make(id, value));

const kindEntry = (kind: Kind, own: string): KindEntry => ({
  id: kind.id,
  name: kind.name,
  plural: kind.plural,
  what: kind.what,
  icon: kind.icon,
  group: kind.group,
  fields: kind.fields as Record<string, FieldInfo>,
  state: kind.state,
  facts: kind.facts,
  single: kind.single,
  permission: permissionsOf(kind),
  own,
});

const abilityParts = {
  logs: 'logs',
  terminal: 'terminal',
  run: 'runner',
  files: 'files',
  inspect: 'inspect',
  beside: 'beside',
  setup: 'setup',
  updates: 'updates',
  history: 'history',
} as const satisfies Record<Ability, keyof Plugin>;

function abilitiesOf(plugin: Plugin, idOf: (key: string) => string): PluginEntry['abilities'] {
  const abilities: PluginEntry['abilities'] = {};
  for (const [ability, part] of Object.entries(abilityParts) as [Ability, (typeof abilityParts)[Ability]][]) {
    const on = plugin[part]?.on;
    if (on) abilities[ability] = on.map(idOf);
  }
  return abilities;
}

function detailsOf(plugin: Plugin): string[] {
  const keys = Object.keys(plugin.provides ?? {});
  const collectors = Object.values(plugin.collect ?? {});
  const full = collectors.filter((collector) => !collector.details);
  if (collectors.length === 0 || plugin.watch) return [];
  if (full.length === 0) return keys;
  const owned = new Set(full.flatMap((collector) => collector.gives ?? []));
  const added = collectors.filter((collector) => collector.details).flatMap((collector) => collector.gives ?? []);
  return full.every((collector) => collector.gives) ? [...new Set(added)].filter((key) => !owned.has(key)) : [];
}

const filled = <T extends object>(value: T) =>
  Object.fromEntries(Object.entries(value).filter(([, part]) => part !== undefined)) as Partial<T>;

export const kindsOf = ({ on }: Action): string[] => (on === undefined ? [] : typeof on === 'string' ? [on] : [...on]);
export const usualAction = (
  id: string,
  on: string | undefined,
  provides: Plugin['provides'],
): ActionInfo | undefined => (on === undefined ? undefined : provides?.[on]?.actions?.[id]);

export function whenOn(when: Action['when'], kind: Kind | undefined): Action['when'] {
  if (!when || !kind) return when;
  const fitting = Object.entries(when).flatMap(([key, values]) => {
    const field = kind.fields[key] as FieldInfo | undefined;
    const known = field?.states ?? field?.choices;
    const valid = known ? values.filter((value) => value === null || String(value) in known) : values;
    return field && valid.length > 0 ? [[key, valid] as const] : [];
  });
  return fitting.length > 0 ? Object.fromEntries(fitting) : undefined;
}

function actionEntry(id: string, action: Action, on: string | undefined, provides: Plugin['provides']): ActionEntry {
  const merged = { ...usualAction(id, on, provides), ...filled({ ...action, on: undefined }) };
  const permission = merged.permission ?? 'change';
  return {
    id,
    name: merged.name ?? id,
    what: merged.what,
    icon: merged.icon,
    on: on === undefined ? undefined : (provides?.[on]?.id ?? on),
    permission,
    rule: action.rule ?? defaultRule(permission),
    when: whenOn(action.when, on === undefined ? undefined : provides?.[on]),
    input: merged.input as Record<string, FieldInfo> | undefined,
    confirm: merged.confirm,
    busy: merged.busy,
    done: merged.done,
    strong: merged.strong,
  };
}
const actionEntries = (id: string, action: Action, provides: Plugin['provides']): ActionEntry[] => {
  const kinds = kindsOf(action);
  return (kinds.length > 0 ? kinds : [undefined]).map((on) => actionEntry(id, action, on, provides));
};

export function toEntry(plugin: Plugin, facts: EntryFacts): PluginEntry {
  const provided = plugin.provides ?? {};
  const idOf = (key: string) => provided[key]?.id ?? key;
  const details = detailsOf(plugin).map(idOf);
  const { connect } = plugin;
  return {
    id: plugin.id,
    name: plugin.name,
    what: plugin.what,
    about: plugin.about,
    group: plugin.group,
    logo: plugin.logo,
    icon: plugin.icon,
    version: plugin.version ?? facts.version,
    from: facts.from,
    readme: facts.readme,
    needs: plugin.needs,
    standard: plugin.standard || undefined,
    popular: plugin.popular,
    reach: plugin.reach ?? [],
    sees: (plugin.sees ?? []).map((kind) => kind.id),
    provides: Object.values(provided)
      .map((kind) => kind.id)
      .filter((id) => !details.includes(id)),
    details,
    kinds: Object.values(provided)
      .filter((kind) => !isStandard(kind))
      .map((kind) => kindEntry(kind, plugin.id)),
    abilities: abilitiesOf(plugin, idOf),
    connect: connect
      ? {
          via: connect.via ?? 'http',
          fields: (connect.fields ?? {}) as Record<string, FieldInfo>,
          signIn: connect.signIn !== undefined,
          optional: connect.optional ?? false,
          guide: connect.guide,
        }
      : null,
    settings: (plugin.settings ?? {}) as Record<string, FieldInfo>,
    collectors: list(plugin.collect, (id, { every, setting }) => ({ id, every, setting })),
    actions: list(plugin.actions, (id, action) => actionEntries(id, action, plugin.provides)).flat(),
    questions: list(plugin.questions, (id, question) => ({
      id,
      what: question.what,
      on: question.on === undefined ? undefined : idOf(question.on),
      input: question.input as Record<string, FieldInfo> | undefined,
      output: question.output as Fields as Record<string, FieldInfo>,
      list: question.list ?? false,
    })),
    alerts: list(plugin.alerts, (id, alert) => ({ ...alert, id, on: idOf(alert.on) })),
    widgets: plugin.widgets ?? [],
    pages: plugin.pages ?? [],
    notifies: plugin.notifier !== undefined,
    ...(plugin.git?.pulls ? { pulls: plugin.git.pulls.name ?? 'pull request' } : {}),
    assistant: plugin.assistant ? { ...plugin.assistant, list: undefined } : null,
  };
}
