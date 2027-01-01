import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import type { Inputs } from '../../src/discovery/importers/types.ts';

const root = join(import.meta.dirname, 'samples');
export const sample = (path: string): Uint8Array => new Uint8Array(readFileSync(join(root, path)));
export function samples(folder: string, place = ''): Inputs {
  const names = readdirSync(join(root, folder));
  const files = Object.fromEntries(names.map((name) => [place + name, sample(`${folder}/${name}`)]));
  const env = files[`${place}environment.env`];
  return { files, variables: env ? (parseEnv(new TextDecoder().decode(env)) as Record<string, string>) : {} };
}
