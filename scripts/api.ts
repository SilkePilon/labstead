import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { type Call, calls } from '../packages/protocol/src/index.ts';
import { permissionsOf, standardKinds } from '../packages/sdk/src/index.ts';
import { inputRows, type Row } from './api/input.ts';
import { outputsIn } from './api/output.ts';
import { inRoot, shortPath } from './lib/paths.ts';
import { line } from './lib/print.ts';

const path = inRoot('docs/develop/api.md');
const mark = '<!-- Everything below this line is made by "pnpm docs:api" -->';
const who: Partial<Record<Call['permission'], string>> = {
  open: 'Nobody has to be signed in',
  anyone: 'Everyone who is signed in',
  owner: 'The owner',
};
const titles: Record<string, string> = {
  access: 'Access',
  actions: 'Actions',
  alerts: 'Alerts',
  apps: 'Apps',
  assistant: 'Assistant',
  boards: 'Pages',
  checks: 'Uptime checks',
  connections: 'Connections',
  discovery: 'Discovery',
  imports: 'Import',
  issues: 'Past alerts',
  items: 'Items',
  login: 'Signing in',
  logs: 'Log errors',
  metrics: 'Metrics',
  plugins: 'Plugins',
  push: 'Push notifications',
  questions: 'Questions',
  series: 'History',
  settings: 'Settings',
  setup: 'Setup',
  space: 'Disk usage',
  store: 'App catalog',
  tasks: 'Tasks',
  updates: 'Updates',
};
const cell = (text: string) => text.replaceAll('|', '\\|').replaceAll('\n', ' ');
const code = (text: string) => `\`${text}\``;
const table = (rows: Row[]) =>
  [
    '| Input | Type | Required | Notes |',
    '|---|---|---|---|',
    ...rows.map(
      ({ name, type, required, notes }) =>
        `| ${code(name)} | ${cell(code(type))} | ${required ? 'Yes' : ''} | ${cell(notes)} |`,
    ),
  ].join('\n');

const folder = inRoot('packages/protocol/src');
const outputs = new Map(
  readdirSync(folder)
    .filter((name) => name.endsWith('.ts'))
    .flatMap((name) => [...outputsIn(readFileSync(`${folder}/${name}`, 'utf8'))]),
);

const describe = ([name, call]: [string, Call]) => {
  const rows = inputRows(call.input);
  const output = outputs.get(name);
  return [
    `#### ${name}`,
    `${call.what}.`,
    `- **Permission:** ${who[call.permission] ?? code(call.permission)}\n- **Access token:** ${call.reads ? 'Yes' : 'No'}\n- **Returns:** ${output ? code(output) : 'Nothing'}`,
    rows.length ? table(rows) : 'No input.',
  ].join('\n\n');
};
const groupOf = (name: string) => name.split('.')[0]!;
const all = Object.entries(calls) as [string, Call][];
const groups = [...new Set(all.map(([name]) => groupOf(name)))].sort((a, b) => a.localeCompare(b));
const untitled = groups.filter((group) => !titles[group]);
if (untitled.length) {
  line(`Give these groups of calls a title in scripts/api.ts: ${untitled.join(', ')}`);
  process.exit(1);
}
const lists = [
  '## Lists',
  'Read these with `GET /api/read/items:<kind>`. The permission is what an account needs to see the list. Where there are two, one is enough.',
  [
    '| Kind | What | Permission |',
    '|---|---|---|',
    ...Object.values(standardKinds)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((kind) => `| ${code(kind.id)} | ${cell(kind.what)} | ${permissionsOf(kind).map(code).join(' or ')} |`),
  ].join('\n'),
];
const made = [
  ...lists,
  '## Calls',
  'The permissions are explained in [Access](../guide/access.md#what-the-permissions-mean). The names of answers are types in `packages/protocol/src`.',
  ...groups.flatMap((group) => [
    `## ${titles[group]}`,
    ...all.filter(([name]) => groupOf(name) === group).map(describe),
  ]),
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
    line(`${shortPath(path)} is out of date. Run "pnpm docs:api" and commit the result.`);
    process.exit(1);
  }
  line(`${shortPath(path)} is up to date, ${all.length} calls.`);
} else {
  writeFileSync(path, next);
  line(`Wrote ${shortPath(path)}, ${all.length} calls.`);
}
