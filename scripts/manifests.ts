import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { inRoot } from './lib/paths.ts';
import { line } from './lib/print.ts';
import { run } from './lib/run.ts';

const file = inRoot('deploy/kubernetes/labstead.yaml');
const space = 'labstead';
const namespace = `apiVersion: v1\nkind: Namespace\nmetadata:\n  name: ${space}\n`;

const rendered = await run('helm', ['template', space, inRoot('deploy/helm/labstead'), '--namespace', space]);
const bodies = rendered
  .split(/^---\s*$/m)
  .map((body) =>
    body
      .split('\n')
      .filter((row) => !/^# Source: |helm\.sh\/(chart|resource-policy): |app\.kubernetes\.io\/managed-by: /.test(row))
      .join('\n')
      .replace(/\n {2}annotations:(?=\n(?:spec|\S)|\s*$)/g, '')
      .trim(),
  )
  .filter(Boolean);
const text = `${[namespace.trim(), ...bodies].join('\n---\n')}\n`;

if (process.argv.includes('--check')) {
  const kept = (await readFile(file, 'utf8').catch(() => '')).split('\n');
  const made = text.split('\n');
  const at = made.findIndex((row, index) => row !== kept[index]);
  if (at !== -1 || kept.length !== made.length) {
    const first = at === -1 ? made.length : at;
    line('deploy/kubernetes/labstead.yaml is old. Run "node scripts/manifests.ts".');
    line(`The first difference is in line ${first + 1}:\n- ${kept[first] ?? ''}\n+ ${made[first] ?? ''}`);
    line(`Made with Helm ${(await run('helm', ['version', '--short'])).trim()}`);
    process.exit(1);
  }
} else {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text);
}
