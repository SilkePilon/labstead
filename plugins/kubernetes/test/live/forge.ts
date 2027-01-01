import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const labFile = process.env.LABSTEAD_LAB_FILE ?? join(homedir(), '.cache/labstead/lab.json');

interface Forge {
  url: string;
  networkUrl: string;
  username: string;
  token: string;
}

export const forge = (): Forge => JSON.parse(readFileSync(labFile, 'utf8')).git;

// biome-ignore lint/suspicious/noExplicitAny: answers of the forge have no fixed shape
async function ask(path: string, method = 'GET', body?: object): Promise<any> {
  const { url, token } = forge();
  const answer = await fetch(`${url}/api/v1${path}`, {
    method,
    headers: { authorization: `token ${token}`, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (answer.status === 404) return undefined;
  const text = await answer.text();
  if (!answer.ok && answer.status !== 409) throw new Error(`${method} ${path}: ${answer.status} ${text}`);
  return text ? JSON.parse(text) : undefined;
}

export async function ensureRepo(name: string): Promise<string> {
  const { networkUrl, username } = forge();
  if (!(await ask(`/repos/${username}/${name}`)))
    await ask('/user/repos', 'POST', { name, auto_init: true, default_branch: 'main' });
  return `${networkUrl}/${username}/${name}.git`;
}

export async function putFile(repo: string, path: string, text: string, message: string): Promise<string> {
  const { username } = forge();
  const place = `/repos/${username}/${repo}/contents/${path}`;
  const known = await ask(`${place}?ref=main`);
  const content = Buffer.from(text).toString('base64');
  const answer = known
    ? await ask(place, 'PUT', { content, message, branch: 'main', sha: known.sha })
    : await ask(place, 'POST', { content, message, branch: 'main' });
  return answer.commit.sha;
}

export const readForge = {
  tree: async (repo: string, path = ''): Promise<{ path: string; size: number }[]> => {
    const name = repo.replace(/^.*\/\/[^/]+\//, '').replace(/\.git$/, '');
    const { tree } = await ask(`/repos/${name}/git/trees/main?recursive=true&per_page=1000`);
    return tree.filter(
      (one: { type: string; path: string }) => one.type === 'blob' && (path === '' || one.path.startsWith(`${path}/`)),
    );
  },
  read: async (repo: string, path: string): Promise<string> => {
    const name = repo.replace(/^.*\/\/[^/]+\//, '').replace(/\.git$/, '');
    return Buffer.from((await ask(`/repos/${name}/contents/${path}?ref=main`)).content, 'base64').toString();
  },
};

export async function kubectl(config: string, args: string[], input?: string): Promise<string> {
  const child = run('kubectl', ['--kubeconfig', config, ...args], { maxBuffer: 2 ** 26 });
  child.child.stdin?.end(input ?? '');
  return (await child).stdout;
}
