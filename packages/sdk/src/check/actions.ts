import type { FieldInfo } from '../fields.ts';
import type { Kind } from '../kind.ts';
import { defaultRule, kindsOf, usualAction } from '../manifest.ts';
import { type ActionPermission, permissions } from '../permissions.ts';
import type { Action, Plugin } from '../plugin.ts';
import { checkFields } from './fields.ts';
import { checkIcon } from './kinds.ts';
import { either, isFunction, type Report } from './problem.ts';
import { checkWords } from './words.ts';

const notForActions = new Set(['status', 'logs', 'pages', 'propose', 'plugins', 'access']);
const allowed = permissions.filter((permission) => !notForActions.has(permission));
const fitting: [RegExp, ActionPermission[], string][] = [
  [/^(delete|remove|wipe|purge|erase|prune|clean up)\b/i, ['delete'], 'deletes something'],
  [/^(reboot|shut down|power off|wake)\b/i, ['machines'], 'changes the state of a machine'],
  [/^(install update|update|upgrade|roll back)\b/i, ['updates', 'propose' as ActionPermission], 'installs an update'],
  [/^(approve|decline)\b/i, ['requests', 'updates', 'change'], 'answers a request'],
  [/^(open terminal|run command)\b/i, ['shell'], 'runs commands'],
  [/^(reveal|show) (key|password|secret|token)/i, ['secrets'], 'shows a secret'],
];
const grave = new Set<ActionPermission>(['delete', 'machines']);

function checkPermission(
  report: Report,
  where: string,
  name: string,
  permission: ActionPermission | undefined,
  usual: boolean,
): void {
  if (permission === undefined) {
    report.error(where, 'The action has no permission', either(allowed));
    return;
  }
  if (!(allowed as string[]).includes(permission)) {
    report.error(where, `"${permission}" is not a permission for an action`, either(allowed));
    return;
  }
  const rule = usual ? undefined : fitting.find(([words]) => words.test(name));
  if (rule && !rule[1].includes(permission)) {
    report.error(
      where,
      `"${name}" ${rule[2]}, but asks for "${permission}"`,
      either(rule[1].filter((id) => !notForActions.has(id))),
    );
  }
}

function checkWhen(report: Report, where: string, when: NonNullable<Action['when']>, kinds: Kind[]): void {
  for (const [key, values] of Object.entries(when)) {
    const fields = kinds.flatMap((kind) => (kind.fields[key] as FieldInfo | undefined) ?? []);
    if (fields.length === 0) {
      const names = kinds.map(({ name }) => name).join(' or ');
      const known = kinds.flatMap((kind) => Object.keys(kind.fields));
      const fix = kinds.length > 0 ? either(new Set(known)) : 'Say on which kind the action works';
      report.error(where, `"${key}" is not a field${names ? ` of ${names}` : ''}`, fix);
      continue;
    }
    const lists = fields.map((field) => field.states ?? field.choices);
    if (lists.some((list) => list === undefined)) continue;
    const known = new Set(lists.flatMap((list) => Object.keys(list ?? {})));
    const wrong = values.filter((value) => value !== null && !known.has(String(value)));
    if (wrong.length > 0) report.error(where, `"${wrong.join(', ')}" is not a value of ${key}`, either(known));
  }
}

interface Place {
  where: string;
  id: string;
  action: Action;
  plugin: Plugin;
}

function checkOnKind(report: Report, { where, id, action, plugin }: Place, on: string | undefined): void {
  const kind = on === undefined ? undefined : plugin.provides?.[on];
  if (on !== undefined && !kind) {
    report.error(where, `"${on}" is not in provides`, either(Object.keys(plugin.provides ?? {})));
  }
  const usual = usualAction(id, on, plugin.provides);
  const name = action.name ?? usual?.name;
  const permission = action.permission ?? usual?.permission;
  if (name === undefined) {
    report.error(
      where,
      `The action has no name${kind ? ` for ${kind.name}` : ''}`,
      kind
        ? `Add a name, or use an action of ${kind.name}: ${Object.keys(kind.actions ?? {}).join(', ')}`
        : 'Add a name such as "Restart app"',
    );
  }
  const asUsual = usual !== undefined && action.permission === undefined;
  checkPermission(report, where, name ?? id, permission, asUsual);
  if (usual?.permission && action.permission && usual.permission !== action.permission) {
    report.warn(where, `${kind?.name} usually asks for "${usual.permission}" here, not "${action.permission}"`);
  }
  if (permission && grave.has(permission) && !asUsual && (action.confirm ?? usual?.confirm) === undefined) {
    report.error(where, 'This cannot be undone and asks nothing', 'Add confirm, with the name and the result');
  }
  if (permission && action.rule === 'allow' && defaultRule(permission) === 'ask') {
    report.warn(where, `"${permission}" is allowed without a question`, 'Leave out rule, then the site asks first');
  }
}

export function checkAction(report: Report, id: string, action: Action, plugin: Plugin, kinds: string[]): void {
  const where = `actions.${id}`;
  if (!/^[a-z][A-Za-z0-9]*$/.test(id)) report.error(where, 'The id of an action is one word in camelCase');
  const on = kindsOf(action);
  if (new Set(on).size !== on.length) report.error(where, 'A kind is named twice');
  if (Array.isArray(action.on) && on.length === 0) report.error(where, 'The list of kinds is empty');
  for (const kind of on.length > 0 ? on : [undefined]) checkOnKind(report, { where, id, action, plugin }, kind);
  const known = on.flatMap((key) => plugin.provides?.[key] ?? []);
  checkWhen(report, `${where}.when`, action.when ?? {}, known);
  if (action.name !== undefined) checkWords(report, `${where}.name`, action.name, { max: 24 });
  checkIcon(report, `${where}.icon`, action.icon);
  if (action.what !== undefined) checkWords(report, `${where}.what`, action.what, { max: 120, ends: 'sentence' });
  if (action.confirm !== undefined)
    checkWords(report, `${where}.confirm`, action.confirm, { max: 120, ends: 'sentence' });
  if (action.busy !== undefined) checkWords(report, `${where}.busy`, action.busy, { max: 32, ends: 'running' });
  if (action.done !== undefined) checkWords(report, `${where}.done`, action.done, { max: 32 });
  checkFields(report, `${where}.input`, (action.input ?? {}) as Record<string, FieldInfo>, kinds);
  if (!isFunction(action.run)) report.error(where, 'The action has no run function');
}
