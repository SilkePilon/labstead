import { readFileSync, writeFileSync } from 'node:fs';
import { type FieldInfo, groups, type Kind, labelOf, permissionsOf, standardKinds } from '../packages/sdk/src/index.ts';
import { inRoot, shortPath } from './lib/paths.ts';
import { line } from './lib/print.ts';

const path = inRoot('docs/plugins/kinds.md');
const mark = '<!-- Everything below this line is made by "pnpm docs:kinds" -->';
const cell = (text: string) => text.replaceAll('|', '\\|').replaceAll('\n', ' ');
const code = (text: string) => `\`${text}\``;
const table = (head: string[], rows: string[][]) =>
  [head, head.map(() => '---'), ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n');

const toneNames = { ok: 'fine', off: 'off', busy: 'busy', look: 'needs attention', bad: 'broken' } as const;
const valuesOf = (field: FieldInfo): string => {
  if (field.states)
    return `One of ${Object.entries(field.states)
      .map(([id, { tone }]) => `${code(id)} (${toneNames[tone]})`)
      .join(', ')}`;
  if (field.choices)
    return `${field.type === 'choices' ? 'Any' : 'One'} of ${Object.keys(field.choices).map(code).join(', ')}`;
  if (field.kind) return `${field.type === 'refs' ? 'Ids' : 'Id'} of ${code(field.kind)}`;
  if (field.fields)
    return `Rows with ${Object.entries(field.fields)
      .map(([id, one]) => `${code(id)} (${one.type}${one.optional ? ', optional' : ''})`)
      .join(', ')}`;
  return '';
};
const sentence = (text: string) => (/[.?]$/.test(text) ? text : `${text}.`);
const notesOf = (field: FieldInfo) =>
  [
    valuesOf(field),
    field.what,
    field.of && `Part of ${code(field.of)}`,
    field.unit && `In ${field.unit}`,
    field.counter && 'Only rises',
    field.example && `For example ${code(field.example)}`,
  ]
    .filter((text): text is string => Boolean(text))
    .map(sentence)
    .join(' ');

const fieldTable = (kind: Kind) =>
  table(
    ['Field', 'Type', 'Needed', 'History', 'Notes'],
    (Object.entries(kind.fields) as [string, FieldInfo][]).map(([id, field]) => [
      code(id),
      code(field.type),
      field.optional ? '' : 'Yes',
      field.history ? 'Yes' : '',
      cell(notesOf(field)),
    ]),
  );
const actionTable = (actions: NonNullable<Kind['actions']>) =>
  table(
    ['Action', 'Button', 'Permission', 'Input', 'What'],
    Object.entries(actions).map(([id, action]) => [
      code(id),
      cell(action.name),
      code(action.permission),
      Object.entries((action.input ?? {}) as Record<string, FieldInfo>)
        .map(([name, field]) => `${code(name)} (${field.type}${field.optional ? ', optional' : ''})`)
        .join(', '),
      cell(action.what ?? ''),
    ]),
  );
type Alert = NonNullable<Kind['watch']>[string];
const limitOf = (alert: Alert, kind: Kind): string => {
  const field = (kind.fields[alert.field] ?? { type: 'number' }) as FieldInfo;
  const unit = field.of || field.type === 'percent' ? '%' : field.type === 'temperature' ? ' °C' : '';
  const amount = (value: number) =>
    field.type === 'time' ? `${Math.round(value / 86_400_000)} days` : `${value.toLocaleString('en-US')}${unit}`;
  const parts = [
    alert.is && `is ${alert.is.map(code).join(' or ')}`,
    alert.above !== undefined &&
      (field.type === 'time' ? `is older than ${amount(alert.above)}` : `is above ${amount(alert.above)}`),
    alert.below !== undefined &&
      (field.type === 'time' ? `is less than ${amount(alert.below)} away` : `is below ${amount(alert.below)}`),
    alert.within && `will be full within ${alert.within}`,
    alert.for && `for ${alert.for}`,
  ];
  return `${code(alert.field)} ${parts.filter(Boolean).join(' ')}`;
};
const alertTable = (kind: Kind) =>
  table(
    ['Alert', 'When', 'Tone', 'Button'],
    Object.values(kind.watch ?? {}).map((alert) => [
      cell(alert.title),
      cell(limitOf(alert, kind)),
      toneNames[alert.tone],
      alert.fix ? code(alert.fix) : '',
    ]),
  );

const describe = (kind: Kind): string[] => {
  const permissions = permissionsOf(kind);
  const facts = (kind.facts ?? []).map((id) => labelOf(id, kind.fields[id] as FieldInfo));
  const same = [...(kind.same?.sure ?? []), ...(kind.same?.likely ?? []), ...(kind.same?.with ?? [])];
  const lines = [
    kind.single && 'There is one of these per connection.',
    facts.length > 0 && `Shown first: ${facts.join(', ')}.`,
    same.length > 0 && `Joined with the same thing from other plugins by ${same.map(code).join(', ')}.`,
    permissions.join() !== 'status' && `Only for people with the permission ${permissions.map(code).join(' or ')}.`,
  ].filter((text): text is string => typeof text === 'string');
  return [
    `### ${kind.id}`,
    sentence(kind.what),
    ...(lines.length > 0 ? [lines.join(' ')] : []),
    fieldTable(kind),
    ...(kind.actions ? [actionTable(kind.actions)] : []),
    ...(kind.watch ? [alertTable(kind)] : []),
  ];
};

const kinds = (Object.values(standardKinds) as Kind[]).sort((a, b) => a.id.localeCompare(b.id));
const made = [
  '## All kinds',
  table(
    ['Group', 'Kinds'],
    groups.flatMap((group) => {
      const own = kinds.filter((kind) => kind.group === group);
      return own.length > 0 ? [[group, own.map(({ id }) => `[${code(id)}](#${id.toLowerCase()})`).join(', ')]] : [];
    }),
  ),
  ...groups.flatMap((group) => {
    const own = kinds.filter((kind) => kind.group === group);
    return own.length > 0 ? [`## ${group}`, ...own.flatMap(describe)] : [];
  }),
].join('\n\n');

const now = readFileSync(path, 'utf8');
const at = now.indexOf(mark);
if (at < 0) {
  line(`${shortPath(path)} misses the line ${mark}`);
  process.exit(1);
}
const next = `${now.slice(0, at)}${mark}\n\n${made}\n`;
if (process.argv.includes('--check')) {
  if (next !== now) {
    line(`${shortPath(path)} is out of date. Run "pnpm docs:kinds" and commit the result.`);
    process.exit(1);
  }
  line(`${shortPath(path)} is up to date, ${kinds.length} kinds.`);
} else {
  writeFileSync(path, next);
  line(`Wrote ${shortPath(path)}, ${kinds.length} kinds.`);
}
