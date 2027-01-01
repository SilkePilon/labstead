import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';

const folder = resolve(import.meta.dirname, '../../../../../store');
const source = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/tree.json';
const tree = (await (await fetch(source, { signal: AbortSignal.timeout(20_000) })).json()) as Record<string, string[]>;
const all = new Set(Object.values(tree).flatMap((names) => names.map((name) => name.replace(/\.\w+$/, ''))));
const wanted = readdirSync(folder)
  .filter((name) => name.endsWith('.yaml') && name !== 'parts.yaml')
  .map((name) => {
    const { logo } = parse(readFileSync(join(folder, name), 'utf8')) as { logo?: string };
    return logo ?? name.slice(0, -5);
  });
const found = [...new Set(wanted)].filter((name) => all.has(name)).sort();
writeFileSync(join(folder, 'logos.json'), `${JSON.stringify(found, null, 2)}\n`);
const missing = wanted.filter((name) => !all.has(name));
process.stdout.write(`${found.length} logos exist${missing.length ? `, missing: ${missing.join(', ')}` : ''}\n`);
process.exitCode = missing.length ? 1 : 0;
