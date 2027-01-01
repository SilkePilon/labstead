import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBuilder } from '@labstead/kit/build';
import { tryPlugin } from '@labstead/kit/try';

export interface GitServer {
  url: string;
  networkUrl: string;
  username: string;
  password: string;
  token: string;
}
export const gitServer = async (): Promise<GitServer | undefined> => {
  try {
    const file = join(process.env.LAB_CACHE ?? join(homedir(), '.cache', 'labstead'), 'lab.json');
    const { git } = JSON.parse(await readFile(file, 'utf8')) as { git?: GitServer };
    return git && (await fetch(`${git.url}/api/healthz`, { signal: AbortSignal.timeout(2000) })).ok ? git : undefined;
  } catch {
    return undefined;
  }
};

export const api = async <T = any>(server: GitServer, method: string, path: string, body?: unknown): Promise<T> => {
  const answer = await fetch(`${server.url}/api/v1${path}`, {
    method,
    headers: { authorization: `token ${server.token}`, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await answer.text();
  if (!answer.ok) throw new Error(`${method} ${path} ${answer.status} ${text}`);
  return (text ? JSON.parse(text) : undefined) as T;
};

export const openLive = async (fields: Record<string, string>) => {
  const builder = createBuilder();
  try {
    const built = await builder.build(fileURLToPath(new URL('..', import.meta.url)));
    return await tryPlugin({ built, fields });
  } finally {
    await builder.close();
  }
};
