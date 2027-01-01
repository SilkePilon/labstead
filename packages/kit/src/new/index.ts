import { cp, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KitError } from '../error.ts';

const templates = fileURLToPath(new URL('./templates/', import.meta.url));
const nameOf = (id: string) => id.charAt(0).toUpperCase() + id.slice(1).replaceAll('-', ' ');

export interface NewOptions {
  id: string;
  name?: string;
  into: string;
  type: 'code' | 'file';
}

export async function createPlugin({ id, name = nameOf(id), into, type }: NewOptions): Promise<string[]> {
  if (!/^[a-z][a-z0-9-]{1,39}$/.test(id))
    throw new KitError(`"${id}" is not an id`, 'Use small letters, digits and dashes');
  if (/['"\\\n:#{}]/.test(name)) throw new KitError(`"${name}" has a character that does not belong in a name`);
  const target = join(into, id);
  if (await stat(target).catch(() => undefined)) throw new KitError(`${target} already exists`);
  await mkdir(into, { recursive: true });
  await cp(join(templates, type), target, { recursive: true });
  const entries = await readdir(target, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    await writeFile(file, text.replaceAll('my-service', id).replaceAll('My service', name));
  }
  return files.sort();
}
