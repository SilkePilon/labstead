import { afterAll } from 'vitest';
import { gitList } from '../../_git/test/list.ts';
import { closeBuilder, openPlugin, pushTo, serverOf } from '../../_git/test/seed.ts';
import { api, type GitServer, gitServer } from './lab.ts';

const mark = Date.now().toString(36);
const [forgejo, gitea] = await Promise.all([gitServer(), serverOf('gitea')]);
afterAll(closeBuilder);

const tokenFor = async (server: GitServer, name: string, scopes: string[]) => {
  const answer = await fetch(`${server.url}/api/v1/users/${server.username}/tokens`, {
    method: 'POST',
    headers: {
      authorization: `Basic ${btoa(`${server.username}:${server.password}`)}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ name, scopes }),
  });
  return ((await answer.json()) as { sha1: string }).sha1;
};

const openWorld = (server: GitServer) => async () => {
  const names = [`list-${mark}`, `list-empty-${mark}`];
  for (const name of names) await api(server, 'POST', '/user/repos', { name, default_branch: 'main' });
  const [repo, empty] = names.map((name) => `${server.username}/${name}`) as [string, string];
  const remote = `${server.url.replace('://', `://${server.username}:${server.password}@`)}/${repo}.git`;
  await pushTo(remote, { 'README.md': '# Home\n' }, { message: 'First' });
  const [writer, reader] = await Promise.all([
    tokenFor(server, `writer-${mark}`, ['write:repository', 'read:user']),
    tokenFor(server, `reader-${mark}`, ['read:repository', 'read:user']),
  ]);
  const open = (token: string) => openPlugin('forgejo', { address: server.url, token });
  const stages = await Promise.all([open(writer), open(reader), open('0'.repeat(40))]);
  const [stage, readOnly, wrong] = stages;
  return {
    ...{ stage, reader: readOnly, wrong, repo, empty, author: server.username },
    addresses: [`${server.url}/${repo}.git`, `${server.url}/${repo}`, `ssh://git@127.0.0.1:2222/${repo}.git`],
    unknown: `${server.url}/${repo}-none`,
    push: (files: Record<string, string | null>, options = {}) => pushTo(remote, files, options),
    protect: (branch: string) =>
      api(server, 'POST', `/repos/${repo}/branch_protections`, { rule_name: branch, enable_push: false }).then(
        () => {},
      ),
    async close() {
      await Promise.all(stages.map((one) => one.close()));
      await Promise.all([repo, empty].map((one) => api(server, 'DELETE', `/repos/${one}`)));
    },
  };
};

gitList('Forgejo', { pulls: true, skip: !forgejo, open: () => openWorld(forgejo!)() });
gitList('Gitea', { pulls: true, skip: !gitea, open: () => openWorld(gitea as GitServer)() });
