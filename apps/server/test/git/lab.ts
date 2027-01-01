import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildAll } from '../../../../packages/kit/src/build/all.ts';
import { parts } from '../../src/parts.ts';
import { createPlugins } from '../../src/plugins/index.ts';
import type { PartList } from '../../src/start.ts';
import { folder } from '../kit/server.ts';

const run = promisify(execFile);
export const wanted = Boolean(process.env.LABSTEAD_LAB);
const file = join(process.env.LAB_CACHE ?? join(homedir(), '.cache/labstead'), 'lab.json');
export const lab = wanted ? JSON.parse(readFileSync(file, 'utf8')) : {};

export const partsWith = async (...only: string[]): Promise<PartList> => {
  const out = folder();
  const results = await buildAll(fileURLToPath(new URL('../../../../plugins', import.meta.url)), out, {
    from: 'labstead',
    only,
  });
  const failed = results.find(({ error }) => error !== undefined);
  if (failed) throw failed.error;
  return { ...parts, plugins: (core) => createPlugins(core, { folder: out, live: false }) };
};
export const inHost = async (container: string, script: string) =>
  (await run('docker', ['exec', container, 'sh', '-ec', script], { timeout: 180_000 })).stdout;
export const forgejo = async (method: string, path: string, body?: unknown): Promise<any> => {
  const answer = await fetch(`${lab.git.url}/api/v1${path}`, {
    method,
    headers: { authorization: `token ${lab.git.token}`, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await answer.text();
  if (!answer.ok) throw new Error(`${method} ${path} ${answer.status} ${text}`);
  return text ? JSON.parse(text) : undefined;
};
export const base64 = (text: string) => Buffer.from(text).toString('base64');
