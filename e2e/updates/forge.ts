import { attempt, readLab, run } from './lab.ts';

const ask = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
  const { url, token } = readLab().git!;
  const answer = await fetch(`${url}/api/v1${path}`, {
    method,
    headers: { authorization: `token ${token}`, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await answer.text();
  if (!answer.ok)
    throw Object.assign(new Error(`${method} ${path} ${answer.status} ${text}`), { status: answer.status });
  return (text ? JSON.parse(text) : undefined) as T;
};
const repo = () => `/repos/${readLab().git!.username}/homelab`;
const again = async <T>(work: () => Promise<T>): Promise<T> => {
  for (let count = 1; ; count++) {
    try {
      return await work();
    } catch (fault) {
      if (count === 8 || !/cannot lock ref|does not match|409/.test(String(fault))) throw fault;
      await new Promise((done) => setTimeout(done, count * 200));
    }
  }
};
const find = (path: string) =>
  ask<{ sha: string; content: string }>('GET', `${repo()}/contents/${path}?ref=main`).catch(() => undefined);

export const inGit = async (path: string) => Buffer.from((await find(path))?.content ?? '', 'base64').toString();
export const putInGit = (path: string, text: string) =>
  again(async () => {
    const known = await find(path);
    const body = { branch: 'main', message: `test: ${path}`, content: Buffer.from(text).toString('base64') };
    return ask(known ? 'PUT' : 'POST', `${repo()}/contents/${path}`, { ...body, ...(known && { sha: known.sha }) });
  });
export const dropFromGit = (path: string) =>
  again(async () => {
    const known = await find(path);
    if (known)
      await ask('DELETE', `${repo()}/contents/${path}`, {
        branch: 'main',
        sha: known.sha,
        message: `test: remove ${path}`,
      });
  });
export const dropLeftovers = async (word: string) => {
  const { tree } = await ask<{ tree: { path: string; type: string }[] }>(
    'GET',
    `${repo()}/git/trees/main?recursive=true&per_page=1000`,
  );
  for (const { path, type } of tree) if (type === 'blob' && path.includes(word)) await dropFromGit(path);
};
export const lastCommit = async (path: string) => {
  const [last] = await ask<{ commit: { message: string } }[]>(
    'GET',
    `${repo()}/commits?sha=main&limit=1&path=${encodeURIComponent(path)}`,
  );
  return last?.commit.message ?? '';
};
export const openPulls = (word: string) =>
  ask<{ number: number; title: string }[]>('GET', `${repo()}/pulls?state=open&limit=50`).then((list) =>
    list.filter(({ title }) => title.includes(word)),
  );
export const mergePull = (id: number) => ask('POST', `${repo()}/pulls/${id}/merge`, { Do: 'merge' });

export const kubectl = (...args: string[]) =>
  run('kubectl', ['--kubeconfig', readLab().k3s!.kubeconfig, '--request-timeout', '60s', ...args]);
export const apply = (text: string) =>
  run('kubectl', ['--kubeconfig', readLab().k3s!.kubeconfig, 'apply', '-f', '-'], text);
export const maybeKubectl = (...args: string[]) =>
  attempt('kubectl', ['--kubeconfig', readLab().k3s!.kubeconfig, ...args]);
export const askArgo = () =>
  maybeKubectl(
    '-n',
    'argocd',
    'annotate',
    'application',
    'homelab',
    'argocd.argoproj.io/refresh=normal',
    '--overwrite',
  );
