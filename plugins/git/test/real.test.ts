import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it } from 'vitest';
import { gitList } from '../../_git/test/list.ts';
import { cache, closeBuilder, openPlugin, pushTo, type Server, serverOf } from '../../_git/test/seed.ts';

const run = promisify(execFile);
const mark = Date.now().toString(36);
const [gogs, gitbucket, soft, bare] = await Promise.all(['gogs', 'gitbucket', 'soft', 'bare'].map(serverOf));
afterAll(closeBuilder);

const post = async (server: Server, path: string, body: object) => {
  const login = `Basic ${Buffer.from(`${server.username}:${server.password}`).toString('base64')}`;
  const answer = await fetch(`${server.url}${path}`, {
    method: 'POST',
    headers: { authorization: server.token ? `token ${server.token}` : login, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!answer.ok) throw new Error(`${path} ${answer.status} ${await answer.text()}`);
  return answer.json() as Promise<{ sha1?: string }>;
};
const webRemote = ({ url, username, password }: Server, repo: string) =>
  `${url.replace('://', `://${username}:${password}@`)}/${repo}.git`;
const repos = [`home-${mark}`, `empty-${mark}`] as const;

const web = (server: Server, path: string, prefix: string) => async () => {
  for (const name of repos) await post(server, path, { name, private: true, auto_init: false });
  const [repo, empty] = repos.map((name) => `${prefix}${server.username}/${name}`) as [string, string];
  await pushTo(webRemote(server, repo), { 'README.md': '# Home\n' }, { message: 'First' });
  const login = { address: server.url, user: server.username };
  const stage = await openPlugin('git', { ...login, key: server.password! });
  const wrong = await openPlugin('git', {
    ...login,
    address: `${server.url}/${repo}.git`,
    key: 'not the password',
  });
  return {
    ...{ stage, wrong, repo, empty, author: 'Alex' },
    addresses: [`${server.url}/${repo}.git`, `${server.url}/${repo}`, `ssh://git@127.0.0.1:2222/${repo}.git`],
    unknown: `${server.url}/${repo}-none.git`,
    push: (files: Record<string, string | null>, options = {}) => pushTo(webRemote(server, repo), files, options),
    close: async () => void (await Promise.all([stage.close(), wrong.close()])),
  };
};

gitList('Gogs over HTTPS', {
  pulls: false,
  skip: !gogs,
  open: () => web(gogs!, '/api/v1/user/repos', '')(),
});
gitList('GitBucket over HTTPS', {
  pulls: false,
  skip: !gitbucket,
  open: () => web(gitbucket!, '/api/v3/user/repos', 'git/')(),
});

const ssh = `ssh -i ${cache}/id -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o IdentitiesOnly=yes -F /dev/null`;
gitList('Soft Serve over SSH', {
  pulls: false,
  skip: !soft,
  async open() {
    const place = new URL(soft!.ssh!);
    for (const name of repos)
      await run('ssh', [
        ...ssh.split(' ').slice(1),
        '-p',
        place.port,
        `admin@${place.hostname}`,
        'repo',
        'create',
        name,
        '-p',
      ]);
    const [repo, empty] = repos;
    const remote = `${soft!.ssh}/${repo}.git`;
    await pushTo(remote, { 'README.md': '# Home\n' }, { ssh, message: 'First' });
    const other = `${cache}/other-${mark}`;
    await run('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', other]);
    const { readFile, rm } = await import('node:fs/promises');
    const stage = await openPlugin('git', { address: soft!.ssh!, key: soft!.key! });
    const wrong = await openPlugin('git', {
      address: `ssh://127.0.0.1:${place.port}/${repo}`,
      key: await readFile(other, 'utf8'),
    });
    await Promise.all([rm(other), rm(`${other}.pub`)]);
    return {
      ...{ stage, repo, empty, author: 'Alex' },
      addresses: [remote, `ssh://127.0.0.1/${repo}`, `git@127.0.0.1:${repo}.git`],
      unknown: `${soft!.ssh}/${repo}-none.git`,
      push: (files, options) => pushTo(remote, files, { ssh, ...options }),
      close: async () => void (await Promise.all([stage.close(), wrong.close()])),
    };
  },
});

const inBare = (command: string) => run('docker', ['exec', 'labstead-gits-bare', 'sh', '-c', command]);
const init = (name: string) =>
  inBare(
    `git init -q --bare /srv/git/${name}.git && touch /srv/git/${name}.git/git-daemon-export-ok && chown -R git:git /srv/git/${name}.git`,
  );

gitList('A bare repository over SSH', {
  pulls: false,
  skip: !bare,
  async open() {
    await Promise.all(repos.map(init));
    const [repo, empty] = repos.map((name) => `srv/git/${name}`) as [string, string];
    const origin = bare!.ssh!.replace('/srv/git', '');
    const remote = `${origin}/${repo}.git`;
    await pushTo(remote, { 'README.md': '# Home\n' }, { ssh, message: 'First' });
    const stage = await openPlugin('git', { address: origin, key: bare!.key! });
    const wrong = await openPlugin('git', { address: origin, key: gogs?.token ?? 'not a key' });
    return {
      ...{ stage, wrong, repo, empty, author: 'Alex' },
      addresses: [remote, `git@127.0.0.1:/${repo}.git`, `ssh://127.0.0.1/${repo}`],
      unknown: `${origin}/${repo}-none.git`,
      push: (files, options) => pushTo(remote, files, { ssh, ...options }),
      async protect(branch) {
        const text = `#!/bin/sh\n[ "$1" = refs/heads/${branch} ] && echo "${branch} is closed" >&2 && exit 1\nexit 0\n`;
        await inBare(`printf '${text}' > /${repo}.git/hooks/update && chmod +x /${repo}.git/hooks/update`);
      },
      close: async () => void (await Promise.all([stage.close(), wrong.close()])),
    };
  },
});

describe.skipIf(!bare)('cgit, which only lets people read', () => {
  it('reads files and commits without a login', async () => {
    const name = `cgit-${mark}`;
    await init(name);
    await pushTo(`${bare!.ssh}/${name}.git`, { 'apps/a.yaml': 'a: 1\n' }, { ssh, message: 'First' });
    await inBare(`git -C /srv/git/${name}.git update-server-info`);
    const stage = await openPlugin('git', { address: `${bare!.url}/${name}.git` });
    const address = `${bare!.url}/${name}.git`;
    const repo = new URL(address).pathname.slice(1).replace(/\.git$/, '');
    expect(await stage.test()).toMatchObject({ name: 'cgit' });
    expect(await stage.call(['git', 'find'], [{ address }])).toMatchObject({ repo, branch: 'main', writes: false });
    expect(await stage.call(['git', 'read'], [{ repo, path: 'apps/a.yaml' }])).toBe('a: 1\n');
    expect(await stage.call(['git', 'commits'], [{ repo }])).toMatchObject([{ title: 'First', author: 'Sam' }]);
    const files = [{ path: 'apps/a.yaml', before: 'a: 1\n', text: 'a: 2\n' }];
    await expect(stage.call(['git', 'commit'], [{ repo, branch: 'main', message: 'x', files }])).rejects.toThrow();
    for (const { error, problems } of await stage.collectAll()) expect([error, problems]).toEqual([undefined, []]);
    expect(stage.one('repo', repo)).toMatchObject({ branch: 'main' });
    await stage.close();
  });
});
