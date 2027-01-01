import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { inRoot } from './lib/paths.ts';
import { line } from './lib/print.ts';
import { run } from './lib/run.ts';

const file = inRoot('deploy/kubernetes/labstead.yaml');
const space = 'labstead';
const namespace = `apiVersion: v1\nkind: Namespace\nmetadata:\n  name: ${space}\n`;

const rendered = await run('helm', ['template', space, inRoot('deploy/helm/labstead'), '--namespace', space]);
const text =
  namespace +
  rendered
    .split('\n')
    .filter((row) => !/^# Source: |helm\.sh\/(chart|resource-policy): |app\.kubernetes\.io\/managed-by: /.test(row))
    .join('\n')
    .replace(/\n {2}annotations:(?=\n(?:spec|\S))/g, '');

if (process.argv.includes('--check')) {
  if ((await readFile(file, 'utf8').catch(() => '')) !== text) {
    line('deploy/kubernetes/labstead.yaml is old. Run "node scripts/manifests.ts".');
    process.exit(1);
  }
} else {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text);
}
