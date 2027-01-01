import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inRoot } from '../lib/paths.ts';

export interface Part {
  file: string;
  part: string;
  name: string;
}

export const listParts = async (): Promise<Part[]> => {
  const folder = inRoot('apps/web/dev');
  const files = (await readdir(folder)).filter((name) => /^check(-\w+)?\.ts$/.test(name)).sort();
  const lists = await Promise.all(
    files.map(async (name) => {
      const file = join(folder, name);
      const text = await readFile(file, 'utf8');
      const start = text.indexOf('const parts');
      const body = text.slice(start, text.indexOf('\n};', start));
      const found = [...body.matchAll(/^ {2}(?:async )?(\w+)(?:\(|: )/gm)].map(([, part]) => part!);
      if (start < 0 || found.length === 0) throw new Error(`${name} has no list of parts`);
      const short = name.replace(/^check-?|\.ts$/g, '') || 'site';
      return found.map((part) => ({ file, part, name: `${short}/${part}` }));
    }),
  );
  return lists.flat();
};
