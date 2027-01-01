import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { size, table } from '../lib/print.ts';

const packed = /\.(png|webp|woff2|jpg|avif|gz|br)$/;

const measure = async (path: string) => {
  const bytes = await readFile(path);
  return { raw: bytes.length, small: packed.test(path) ? bytes.length : gzipSync(bytes).length };
};

const filesIn = async (folder: string) =>
  (await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

const sum = async (paths: string[]) => {
  const all = await Promise.all(paths.map(measure));
  return all.reduce((total, one) => ({ raw: total.raw + one.raw, small: total.small + one.small }), {
    raw: 0,
    small: 0,
  });
};

export const reportSizes = async (out: string) => {
  const top = (await readdir(out, { withFileTypes: true })).filter((entry) => entry.isFile()).map(({ name }) => name);
  const site = await filesIn(join(out, 'apps/web/out'));
  const groups: [string, string[]][] = [
    ['server', top.filter((name) => name.endsWith('.js')).map((name) => join(out, name))],
    ['sandbox', await filesIn(join(out, 'node_modules'))],
    ['plugins', await filesIn(join(out, 'plugins'))],
    ['site, scripts', site.filter((path) => path.endsWith('.js'))],
    ['site, styles', site.filter((path) => path.endsWith('.css'))],
    ['site, other files', site.filter((path) => !/\.(js|css)$/.test(path))],
    ['all', await filesIn(out)],
  ];
  const rows = await Promise.all(
    groups
      .filter(([, paths]) => paths.length > 0)
      .map(async ([name, paths]) => {
        const { raw, small } = await sum(paths);
        return [name, `${paths.length} ${paths.length === 1 ? 'file' : 'files'}`, size(raw), `${size(small)} gzip`];
      }),
  );
  table(rows);
};
