import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type BuildResult, buildAll } from '../packages/kit/src/build/all.ts';
import { pluginGroups } from '../packages/sdk/src/index.ts';
import { inRoot } from './lib/paths.ts';
import { line } from './lib/print.ts';
import { run } from './lib/run.ts';
import { drawMap, type Row } from './readme/map.ts';

type Manifest = NonNullable<BuildResult['built']>['manifest'];
const path = '.github/media/plugins.svg';
const HIDDEN = new Set(['demo']);

const tracked = await run('git', ['ls-files', 'plugins/*/plugin.*']);
const names = [...new Set(tracked.split('\n').flatMap((file) => file.split('/')[1] ?? []))];
const folder = await mkdtemp(join(tmpdir(), 'labstead-map-'));
const results = await buildAll(inRoot('plugins'), folder, { only: names });
await rm(folder, { recursive: true, force: true });

const manifests = results.map(({ name, built, error }): Manifest => {
  if (!built) throw new Error(`${name} does not build: ${error instanceof Error ? error.message : error}`);
  return built.manifest;
});
const stateOf = ({ assistant, notifies, actions, abilities }: Manifest) => {
  if (assistant) return 'model';
  if (notifies) return 'send';
  return actions.length > 0 || 'updates' in abilities || 'setup' in abilities ? 'control' : 'show';
};
const shown = manifests.filter(({ id }) => !HIDDEN.has(id));
const rows = pluginGroups
  .map(
    (name): Row => ({
      name,
      items: shown
        .filter(({ group }) => group === name)
        .map((manifest) => ({ label: manifest.name, what: manifest.what, state: stateOf(manifest) }) as const)
        .sort((a, b) => a.label.localeCompare(b.label)),
    }),
  )
  .filter(({ items }) => items.length > 0);
const svg = drawMap(`${shown.length} plugins are included`, rows);

if (process.argv.includes('--check')) {
  if ((await readFile(inRoot(path), 'utf8').catch(() => '')) !== svg) {
    line(`${path} is old. Run "node scripts/readme-map.ts".`);
    process.exit(1);
  }
} else {
  await writeFile(inRoot(path), svg);
  line(`${path}  ${shown.length} plugins in ${rows.length} groups`);
}
