import type { FieldInfo } from '../fields.ts';
import type { Kind } from '../kind.ts';
import { standardKinds } from '../kinds/index.ts';
import { isStandard } from '../manifest.ts';
import { type Plugin, pluginGroups } from '../plugin.ts';
import { checkAction } from './actions.ts';
import { checkConnect, checkFinds, checkReach } from './connect.ts';
import { checkFields } from './fields.ts';
import { checkIcon, checkKind, checkWatchdog } from './kinds.ts';
import { either, isFunction, type Problem, Report } from './problem.ts';
import { checkWidget } from './widgets.ts';
import { checkWords } from './words.ts';

const units: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86_400 };
const secondsOf = (every: string) => {
  const [, amount, unit] = /^(\d+)([smhd])$/.exec(every) ?? [];
  return amount === undefined ? undefined : Number(amount) * units[unit!]!;
};

const abilities = {
  logs: ['read'],
  terminal: ['open'],
  runner: ['run'],
  files: ['read'],
  inspect: ['read'],
  beside: ['start', 'run', 'stop'],
  setup: ['read', 'plan', 'apply'],
  updates: ['install'],
  history: ['read'],
} as const;

function checkBasics(report: Report, plugin: Plugin): void {
  if (!/^[a-z][a-z0-9-]{1,39}$/.test(plugin.id))
    report.error('id', `"${plugin.id}" is not an id`, 'Use small letters, digits and dashes');
  if (typeof plugin.name !== 'string' || plugin.name.length < 2 || plugin.name.length > 24)
    report.error('name', 'The name has 2 to 24 characters');
  checkWords(report, 'what', plugin.what, { max: 48 });
  checkWords(report, 'about', plugin.about, { max: 240, ends: 'sentence' });
  if (!pluginGroups.includes(plugin.group))
    report.error('group', `There is no group "${plugin.group}"`, either(pluginGroups));
  if (plugin.version !== undefined && !/^\d+\.\d+\.\d+/.test(plugin.version))
    report.error('version', `"${plugin.version}" is not a version`, 'Use a version such as 1.0.0');
  if (plugin.logo === undefined && plugin.icon === undefined)
    report.error('logo', 'The plugin has no picture', 'Add logo, or icon when there is no logo');
  if (plugin.logo !== undefined && !/^[a-z0-9][a-z0-9-]*$/.test(plugin.logo))
    report.error('logo', `"${plugin.logo}" is not the name of a logo`);
  checkIcon(report, 'icon', plugin.icon);
  if (plugin.needs !== undefined && !/^[a-z][a-z0-9-]+$/.test(plugin.needs))
    report.error('needs', `"${plugin.needs}" is not the id of a plugin`);
}

function checkCollectors(report: Report, plugin: Plugin): void {
  const provides = Object.keys(plugin.provides ?? {});
  const collectors = Object.entries(plugin.collect ?? {});
  if (provides.length > 0 && collectors.length === 0 && !plugin.watch) {
    report.error('provides', 'Nothing collects the kinds in provides', 'Add collect or watch');
  }
  for (const [id, { every, setting, gives, details, run }] of collectors) {
    const where = `collect.${id}`;
    const seconds = secondsOf(every);
    if (seconds === undefined) report.error(where, `"${every}" is not a time`, 'Use a time such as 30s, 5m or 1h');
    else if (seconds < 5) report.error(where, `Every ${every} is too often`, 'Use 5s or more, or watch for live data');
    if (setting !== undefined && !(setting in (plugin.settings ?? {})))
      report.error(where, `There is no setting "${setting}"`);
    for (const key of gives ?? [])
      if (!provides.includes(key)) report.error(where, `"${key}" in gives is not in provides`, either(provides));
    if (!gives && collectors.length > 1)
      report.warn(where, 'It is not clear which kinds this collector returns', 'Add gives');
    if (details && provides.length > 1 && !gives)
      report.warn(where, 'It is not clear which kinds get details', 'Add gives');
    if (!isFunction(run)) report.error(where, 'The collector has no run function');
  }
}

function checkAbilities(report: Report, plugin: Plugin, seen: string[]): void {
  for (const [ability, functions] of Object.entries(abilities)) {
    const part = plugin[ability as keyof typeof abilities] as ({ on: string[] } & Record<string, unknown>) | undefined;
    if (!part) continue;
    for (const kind of part.on ?? []) {
      if (!seen.includes(kind)) report.error(ability, `"${kind}" is not in provides or sees`, either(seen));
    }
    if ((part.on ?? []).length === 0) report.error(ability, 'It is not clear for which kinds this works', 'Add on');
    for (const name of functions) if (!isFunction(part[name])) report.error(ability, `The function ${name} is missing`);
  }
  if (plugin.notifier && !isFunction(plugin.notifier.send)) report.error('notifier', 'The function send is missing');
}

function checkSettings(report: Report, settings: Record<string, FieldInfo>, kinds: string[]): void {
  checkFields(report, 'settings', settings, kinds);
  for (const [key, field] of Object.entries(settings)) {
    if (field.default === undefined && !field.optional) {
      report.error(
        `settings.${key}`,
        'The setting has no default',
        'A plugin works without changing settings. Add default or optional',
      );
    }
    if (field.type === 'secret')
      report.error(`settings.${key}`, 'A setting cannot be secret', 'Use a field of the connection');
  }
}

export function checkPlugin(plugin: Plugin): Problem[] {
  const report = new Report();
  const provided = Object.values(plugin.provides ?? {});
  const seen = [
    ...Object.keys(plugin.provides ?? {}),
    ...provided.map((kind) => kind.id),
    ...(plugin.sees ?? []).map((kind) => kind.id),
  ];
  const kinds = new Map<string, Kind>(
    [...Object.values(standardKinds), ...provided].map((kind) => [kind.id, kind as Kind]),
  );
  const ids = [...kinds.keys()];
  checkBasics(report, plugin);
  for (const [key, kind] of Object.entries(plugin.provides ?? {})) {
    if (key !== kind.id)
      report.error(`provides.${key}`, `The key differs from the id "${kind.id}"`, 'Use the id as key');
    const same =
      isStandard(kind) && JSON.stringify(standardKinds[kind.id as keyof typeof standardKinds]) === JSON.stringify(kind);
    if (!same) checkKind(report, kind, ids);
  }
  checkCollectors(report, plugin);
  if (plugin.connect) checkConnect(report, plugin.connect, plugin);
  checkReach(report, plugin.reach ?? [], Object.keys(plugin.connect?.fields ?? {}));
  const { finds } = plugin;
  if (finds) checkFinds(report, Array.isArray(finds) ? finds : [finds], plugin);
  checkSettings(report, (plugin.settings ?? {}) as Record<string, FieldInfo>, ids);
  for (const [id, action] of Object.entries(plugin.actions ?? {})) checkAction(report, id, action, plugin, ids);
  for (const [id, question] of Object.entries(plugin.questions ?? {})) {
    checkWords(report, `questions.${id}.what`, question.what, { max: 120 });
    if (question.on !== undefined && !kinds.has(question.on))
      report.error(`questions.${id}`, `There is no kind "${question.on}"`);
    checkFields(report, `questions.${id}.input`, (question.input ?? {}) as Record<string, FieldInfo>, ids);
    checkFields(report, `questions.${id}.output`, question.output as Record<string, FieldInfo>, ids);
    if (!isFunction(question.run)) report.error(`questions.${id}`, 'The question has no run function');
  }
  for (const [id, alert] of Object.entries(plugin.alerts ?? {})) {
    const kind = plugin.provides?.[alert.on];
    if (kind) checkWatchdog(report, `alerts.${id}`, alert, kind, Object.keys(plugin.actions ?? {}));
    else report.error(`alerts.${id}`, `"${alert.on}" is not in provides`, either(Object.keys(plugin.provides ?? {})));
  }
  for (const widget of plugin.widgets ?? []) checkWidget(report, widget, plugin, kinds);
  for (const [index, page] of (plugin.pages ?? []).entries()) {
    checkWords(report, `pages.${index + 1}.name`, page.name, { max: 14 });
    checkIcon(report, `pages.${index + 1}.icon`, page.icon);
  }
  checkAbilities(report, plugin, seen);
  return report.problems;
}
