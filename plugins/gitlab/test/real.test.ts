import { afterAll, describe, expect, it } from 'vitest';
import { gitList } from '../../_git/test/list.ts';
import { closeBuilder, openPlugin, pushTo, serverOf } from '../../_git/test/seed.ts';

const server = await serverOf('gitlab');
const mark = Date.now().toString(36);
const expires = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
afterAll(closeBuilder);

const api = async <T = any>(method: string, where: string, body?: object): Promise<T> => {
  const answer = await fetch(`${server!.url}/api/v4${where}`, {
    method,
    headers: { 'private-token': server!.token!, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await answer.text();
  if (!answer.ok) throw new Error(`${method} ${where} ${answer.status} ${text}`);
  return (text ? JSON.parse(text) : undefined) as T;
};
const open = (token: string) => openPlugin('gitlab', { address: server!.url, token });
const makeProject = async (name: string, namespace_id: number) =>
  api<{ id: number; path_with_namespace: string }>('POST', '/projects', { name, namespace_id, default_branch: 'main' });
const remoteOf = (repo: string) => `${server!.url.replace('://', `://oauth2:${server!.token}@`)}/${repo}.git`;

gitList('GitLab with a token of a group', {
  pulls: true,
  skip: !server,
  async open() {
    const group = await api('POST', '/groups', { name: `home-${mark}`, path: `home-${mark}` });
    const inner = await api('POST', '/groups', { name: 'lab', path: 'lab', parent_id: group.id });
    const [home, empty] = await Promise.all([makeProject('apps', inner.id), makeProject('empty', inner.id)]);
    const repo = home.path_with_namespace;
    await pushTo(remoteOf(repo), { 'README.md': '# Home\n' }, { message: 'First' });
    const tokenFor = async (scopes: string[], access_level: number) =>
      (
        await api('POST', `/groups/${group.id}/access_tokens`, {
          name: scopes.join(),
          scopes,
          access_level,
          expires_at: expires,
        })
      ).token as string;
    const stages = await Promise.all([
      open(await tokenFor(['api'], 40)),
      open(await tokenFor(['read_api'], 40)),
      open('glpat-not-a-real-token'),
    ]);
    const [stage, reader, wrong] = stages;
    return {
      ...{ stage, reader, wrong, repo, empty: empty.path_with_namespace },
      addresses: [
        `${server!.url}/${repo}.git`,
        `${server!.url}/${repo}/-/tree/main`,
        `ssh://git@127.0.0.1:2222/${repo}.git`,
      ],
      emptyAddress: `${server!.url}/${empty.path_with_namespace}.git`,
      unknown: `${server!.url}/${repo}-none.git`,
      push: (files, options) => pushTo(remoteOf(repo), files, options),
      async protect(branch) {
        await api('DELETE', `/projects/${home.id}/protected_branches/${branch}`).catch(() => {});
        await api('POST', `/projects/${home.id}/protected_branches`, { name: branch, push_access_level: 0 });
      },
      async close() {
        await Promise.all(stages.map((one) => one.close()));
        await api('DELETE', `/groups/${group.id}`);
      },
    };
  },
});

describe.skipIf(!server)('GitLab with a token of one project', () => {
  it('reads, commits and collects', async () => {
    const user = await api<{ namespace_id: number }>('GET', '/user');
    const project = await makeProject(`one-${mark}`, user.namespace_id);
    const repo = project.path_with_namespace;
    await pushTo(remoteOf(repo), { 'a.yaml': 'a: 1\n' }, { message: 'First' });
    const { token } = await api('POST', `/projects/${project.id}/access_tokens`, {
      ...{ name: 'labstead', scopes: ['api'], access_level: 30, expires_at: expires },
    });
    await api('POST', `/projects/${project.id}/protected_branches`, { name: 'main', push_access_level: 30 }).catch(
      () => {},
    );
    const stage = await open(token);
    expect(await stage.test()).toMatchObject({ name: 'GitLab', version: expect.stringMatching(/^\d+\.\d+/) });
    expect(await stage.call(['git', 'find'], [{ address: `${server!.url}/${repo}` }])).toMatchObject({
      repo,
      writes: true,
    });
    const files = [{ path: 'a.yaml', before: 'a: 1\n', text: 'a: 2\n' }];
    const made = await stage.call(
      ['git', 'commit'],
      [{ repo, branch: 'labstead/one', from: 'main', message: 'Two', files }],
    );
    expect(made).toHaveProperty('id');
    for (const { collector, error, problems } of await stage.collectAll())
      expect([collector, error, problems]).toEqual([collector, undefined, []]);
    expect(stage.all('repo').map(({ id }) => id)).toEqual([repo]);
    await stage.close();
    await api('DELETE', `/projects/${project.id}`);
  }, 60_000);
});
