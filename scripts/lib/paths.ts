import { existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

export const root = resolve(import.meta.dirname, '../..');
export const inRoot = (...parts: string[]) => join(root, ...parts);
export const shortPath = (path: string) => relative(process.cwd(), path) || '.';

export class Missing extends Error {}

export const need = (path: string, what: string): string => {
  const full = inRoot(path);
  if (!existsSync(full)) throw new Missing(`${path} is missing, so there is no ${what} yet`);
  return full;
};
