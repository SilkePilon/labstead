import { createHash } from 'node:crypto';
import { cp, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import { inRoot, need } from '../lib/paths.ts';
import { run } from '../lib/run.ts';

const text = /\.(html|txt|js|json|css)$/;

const fixBuildId = async (site: string, id: string) => {
  const entries = await readdir(site, { recursive: true, withFileTypes: true });
  const paths = entries.map((entry) => ({ path: join(entry.parentPath, entry.name), file: entry.isFile() }));
  const texts = await Promise.all(
    paths
      .filter(({ path, file }) => file && text.test(path))
      .map(async ({ path }) => ({
        path,
        place: relative(site, path).replaceAll(id, ''),
        content: await readFile(path, 'utf8'),
      })),
  );
  const hash = createHash('sha256');
  const scripts = texts.filter(({ path }) => /\.(js|css)$/.test(path));
  for (const { place, content } of scripts.sort((a, b) => (a.place < b.place ? -1 : 1))) {
    hash.update(place).update(content.replaceAll(id, ''));
  }
  const fixed = hash.digest('hex').slice(0, id.length);
  const named = texts.filter(({ content }) => content.includes(id));
  await Promise.all(named.map(({ path, content }) => writeFile(path, content.replaceAll(id, fixed))));
  const folders = paths.filter(({ path }) => basename(path).includes(id)).sort((a, b) => b.path.length - a.path.length);
  for (const { path } of folders) await rename(path, join(dirname(path), basename(path).replaceAll(id, fixed)));
};

export const buildSite = async (out: string) => {
  need('apps/web/src/app', 'site');
  await run('pnpm', ['--filter', '@labstead/web', 'run', 'build'], {
    env: { NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1' },
  });
  const site = join(out, 'apps/web/out');
  await cp(inRoot('apps/web/out'), site, { recursive: true });
  await fixBuildId(site, (await readFile(inRoot('apps/web/.next/BUILD_ID'), 'utf8')).trim());
};
