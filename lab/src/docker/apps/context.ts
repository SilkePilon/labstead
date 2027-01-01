import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { answers } from '../../http.ts';
import { labDir } from '../../paths.ts';
import { waitFor } from '../../wait.ts';
import { engine, localUrl, networkUrl } from '../host.ts';
import type { Secrets } from '../secrets.ts';

export type Details = Record<string, unknown>;
export type SetUp = (secrets: Secrets) => Promise<Details>;

export const addressesOf = (port: number) => ({ url: localUrl(port), networkUrl: networkUrl(port) });

export async function ready(port: number, path: string, statuses = [200], seconds = 240): Promise<string> {
  const url = localUrl(port);
  await waitFor(`port ${port}`, seconds, () => answers(`${url}${path}`, statuses));
  return url;
}

export async function runScript(container: string, file: string, input: unknown): Promise<Details> {
  const script = await readFile(join(labDir, 'docker', 'scripts', file));
  const output = await engine(
    ['exec', '-i', '-w', '/app', '-e', `LAB_INPUT=${JSON.stringify(input)}`, container, 'node', '-'],
    { input: script },
  );
  return JSON.parse(output.split('\n').at(-1)!);
}

export async function readLabFile(name: string): Promise<any> {
  return JSON.parse(await readFile(join(labDir, 'docker', name), 'utf8'));
}
