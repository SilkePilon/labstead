import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { isDarkLogo } from '../apps/server/src/http/logos.ts';
import { inRoot } from './lib/paths.ts';
import { line } from './lib/print.ts';
import { run } from './lib/run.ts';

const SOURCE = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons';
const SIMPLE = 'https://cdn.jsdelivr.net/npm/simple-icons@16.42.0';
const GROUND = 0.013;
const LEAST = 2.4;
const LIGHT = '#f2f2f2';
const AT_ONCE = 2;
const PAUSE = 500;
const LARGEST = 48 * 1024;
const folder = inRoot('apps/web/public/logos');
const bare = (file: string) => file.replace(/\.\w+$/, '');
const read = async (url: string) => {
  const answer = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!answer.ok) throw new Error(`${url} answers ${answer.status}`);
  return Buffer.from(await answer.arrayBuffer());
};
const listOf = async (path: string) => JSON.parse(await readFile(inRoot(path), 'utf8')) as string[];
const inPlugins = async () => {
  const names: string[] = [];
  for (const entry of await readdir(inRoot('plugins'), { withFileTypes: true, recursive: true })) {
    if (!entry.name.endsWith('.ts') || entry.parentPath.includes('node_modules') || /\/test\b/.test(entry.parentPath))
      continue;
    const text = await readFile(`${entry.parentPath}/${entry.name}`, 'utf8');
    names.push(...[...text.matchAll(/\blogo: '([a-z0-9-]+)'/g)].map(([, name]) => name!));
  }
  return names;
};

await mkdir(folder, { recursive: true });
const tree = JSON.parse((await read(`${SOURCE}/tree.json`)).toString()) as Record<string, string[]>;
const kinds = new Map(['webp', 'png', 'svg'].flatMap((kind) => (tree[kind] ?? []).map((name) => [bare(name), kind])));
const have = new Map((await readdir(folder)).map((file) => [bare(file), file]));
const wanted = [
  ...new Set([...(await listOf('scripts/logos.json')), ...(await listOf('store/logos.json')), ...(await inPlugins())]),
].sort();
const get = async (name: string) => {
  let kind = kinds.get(name);
  if (!kind) return;
  let bytes = await read(`${SOURCE}/${kind}/${name}.${kind}`);
  if (kind === 'svg' && bytes.length > LARGEST && tree.png?.includes(`${name}.png`)) {
    kind = 'png';
    bytes = await read(`${SOURCE}/${kind}/${name}.${kind}`);
  }
  await new Promise((done) => setTimeout(done, PAUSE));
  const file = `${folder}/${name}.${kind}`;
  await writeFile(file, bytes);
  have.set(name, `${name}.${kind}`);
  if (bytes.length <= LARGEST || kind === 'svg') return;
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-vf', 'scale=160:-1', `${folder}/${name}.small.webp`]);
  await rm(file);
  await rename(`${folder}/${name}.small.webp`, `${folder}/${name}.webp`);
  have.set(name, `${name}.webp`);
};
const all = async (names: string[]) => {
  const left = names.filter((name) => !have.has(name) && kinds.has(name));
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let name = left.pop(); name; name = left.pop()) await get(name);
    }),
  );
};
await all(wanted);
const dark: string[] = [];
for (const name of wanted) {
  const file = have.get(name);
  if (file?.endsWith('.svg') && isDarkLogo(await readFile(`${folder}/${file}`, 'utf8'))) dark.push(`${name}-light`);
}
await all(dark);
const lightOf = (color: string) => {
  const [r, g, b] = [0, 2, 4].map((at) => {
    const part = Number.parseInt(color.slice(at, at + 2), 16) / 255;
    return part <= 0.04 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const simple = (await listOf('scripts/logos-simple.json')).filter((name) => !have.has(name));
if (simple.length) {
  const data = JSON.parse((await read(`${SIMPLE}/data/simple-icons.json`)).toString()) as {
    title: string;
    slug?: string;
    hex: string;
  }[];
  const plain = (title: string) =>
    title
      .toLowerCase()
      .replaceAll('+', 'plus')
      .replaceAll('.', 'dot')
      .replaceAll('&', 'and')
      .normalize('NFD')
      .replace(/[^a-z0-9]/g, '');
  const colors = new Map(data.map(({ title, slug, hex }) => [slug ?? plain(title), hex]));
  for (const name of simple) {
    const color = colors.get(name);
    if (!color) continue;
    const isClear = (lightOf(color) + 0.05) / (GROUND + 0.05) >= LEAST;
    const svg = (await read(`${SIMPLE}/icons/${name}.svg`)).toString();
    await writeFile(`${folder}/${name}.svg`, svg.replace('<svg ', `<svg fill="${isClear ? `#${color}` : LIGHT}" `));
    have.set(name, `${name}.svg`);
  }
}
const missing = wanted.filter((name) => !have.has(name));
line(`${have.size} files`);
if (missing.length) line(`No logo: ${missing.join(', ')}`);
