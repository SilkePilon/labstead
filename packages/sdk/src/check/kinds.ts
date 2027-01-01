import { icons } from '../icons.ts';
import { groups, type Kind, permissionsOf, type Watchdog } from '../kind.ts';
import { standardKinds } from '../kinds/index.ts';
import { permissions } from '../permissions.ts';
import { checkFields } from './fields.ts';
import { either, type Report } from './problem.ts';
import { checkWords } from './words.ts';

const known: ReadonlySet<string> = new Set(icons);
const common = ['name', 'app', 'machine'];

export function checkIcon(report: Report, where: string, icon: string | undefined): void {
  if (icon !== undefined && !known.has(icon)) {
    const near = icons.filter((name) => name.includes(icon) || icon.includes(name)).slice(0, 5);
    report.error(
      where,
      `There is no icon "${icon}"`,
      near.length > 0 ? either(near) : 'The names are in packages/sdk/src/icons.ts',
    );
  }
}

export function checkWatchdog(
  report: Report,
  where: string,
  alert: Watchdog,
  kind: Kind,
  actions: Iterable<string>,
): void {
  const field = kind.fields[alert.field] as Kind['fields'][string] | undefined;
  if (!field) {
    report.error(where, `${kind.name} has no field "${alert.field}"`, either(Object.keys(kind.fields)));
    return;
  }
  if ([alert.above, alert.below, alert.is, alert.within].every((limit) => limit === undefined)) {
    report.error(where, 'The alert has no limit', 'Add above, below, is or within');
  }
  for (const value of alert.is ?? []) {
    const values = field.type === 'flag' ? ['true', 'false'] : Object.keys(field.states ?? field.choices ?? {});
    if (!values.includes(value)) report.error(where, `"${value}" is not a value of ${alert.field}`, either(values));
  }
  checkWords(report, `${where}.title`, alert.title, { max: 48, starts: false });
  if (alert.why !== undefined) checkWords(report, `${where}.why`, alert.why, { max: 80, starts: false });
  for (const [, name] of `${alert.title} ${alert.why ?? ''}`.matchAll(/\{(\w+)\}/g)) {
    if (!common.includes(name!) && !(name! in kind.fields))
      report.error(where, `{${name}} is not a field of ${kind.name}`);
  }
  const fixes = [...actions, ...Object.keys(kind.actions ?? {})];
  if (alert.fix !== undefined && !fixes.includes(alert.fix))
    report.error(where, `"${alert.fix}" in fix is not an action`, either(fixes));
}

export function checkKind(report: Report, kind: Kind, kinds: string[]): void {
  const where = `provides.${kind.id}`;
  if (Object.hasOwn(standardKinds, kind.id)) {
    report.error(where, `"${kind.id}" is the id of a shared kind`, 'Import the shared kind, or use another id');
    return;
  }
  if (!/^[a-z][A-Za-z0-9]{1,39}$/.test(kind.id)) report.error(where, 'The id of a kind is one word in camelCase');
  checkWords(report, `${where}.name`, kind.name, { max: 24 });
  checkWords(report, `${where}.plural`, kind.plural, { max: 24 });
  checkWords(report, `${where}.what`, kind.what, { max: 120 });
  checkIcon(report, `${where}.icon`, kind.icon);
  if (!groups.includes(kind.group)) report.error(`${where}.group`, `There is no group "${kind.group}"`, either(groups));
  const wanted = permissionsOf(kind);
  if (!wanted.length)
    report.error(`${where}.permission`, 'The list of permissions is empty', 'Leave it out or name one');
  for (const permission of wanted) {
    if (!permissions.includes(permission))
      report.error(`${where}.permission`, `There is no permission "${permission}"`, either(permissions));
  }
  if ('private' in kind)
    report.error(`${where}.private`, 'A kind has no "private"', "Name who may see it, for example permission: 'logs'");
  const fields = Object.keys(kind.fields);
  checkFields(report, where, kind.fields as Parameters<typeof checkFields>[2], kinds, true);
  if (kind.state !== undefined && kind.fields[kind.state]?.type !== 'state') {
    report.error(`${where}.state`, `"${kind.state}" is not a field of type state`);
  }
  for (const key of [...(kind.facts ?? []), ...(kind.same?.sure ?? []), ...(kind.same?.likely ?? [])]) {
    if (!fields.includes(key)) report.error(where, `"${key}" in facts or same is not a field`, either(fields));
  }
  for (const [id, alert] of Object.entries(kind.watch ?? {}))
    checkWatchdog(report, `${where}.watch.${id}`, alert, kind, []);
}
