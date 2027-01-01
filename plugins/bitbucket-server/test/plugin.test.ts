import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { forgeWorld } from '../../_git/test/forge-world.ts';
import { gitList, type World } from '../../_git/test/list.ts';
import { closeBuilder } from '../../_git/test/seed.ts';
import { FakeDataCenter } from './fake.ts';

const options = {
  ...{ plugin: 'bitbucket-server', repo: 'HOME/lab', empty: 'HOME/empty', author: 'Alex Jansen' },
  fields: (address: string, token: string) => ({ address, token }),
  addresses: (url: string) => [
    `${url}/scm/home/lab.git`.replace('/scm/home/lab', '/scm/HOME/lab'),
    `${url}/projects/HOME/repos/lab/browse`,
    'ssh://git@127.0.0.1:7999/HOME/lab.git',
  ],
  unknown: (url: string) => `${url}/scm/home/none.git`,
};
afterAll(closeBuilder);

gitList('Bitbucket Data Center', { pulls: true, open: forgeWorld(new FakeDataCenter(), options) });

describe('Bitbucket Data Center', () => {
  const server = new FakeDataCenter();
  let world: World;
  beforeAll(async () => {
    world = await forgeWorld(server, options)();
  });
  afterAll(() => world.close());
  const git = <T>(what: string, args: object) =>
    world.stage.call(['git', ...what.split('.')], [{ repo: 'HOME/lab', ...args }]) as Promise<T>;

  it('tells its version', async () => {
    expect(await world.stage.test()).toEqual({ name: 'Bitbucket', version: '9.4.2' });
  });
  it('shows repositories, pull requests and changes', async () => {
    const files = [{ path: 'README.md', before: '# Home\n', text: '# Lab\n' }];
    await git('commit', { branch: 'labstead/one', from: 'main', message: 'Change', files });
    const change = { branch: 'labstead/one', into: 'main', title: 'Change', text: '' };
    const { id } = await git<{ id: string }>('pulls.propose', change);
    server.builds.failed = 1;
    for (const { collector, error, problems } of await world.stage.collectAll())
      expect([collector, error, problems]).toEqual([collector, undefined, []]);
    expect(
      world.stage
        .all('repo')
        .map((one) => one.id)
        .sort(),
    ).toEqual(['HOME/empty', 'HOME/lab']);
    expect(world.stage.all('pullRequest')).toMatchObject([{ id: `HOME/lab#${id}`, checks: 'failed', author: 'Alex' }]);
    expect(world.stage.all('change')).toMatchObject([{ name: 'First', author: 'Sam' }]);
  });
  it('tells why a merge waits, and that the token of a repository cannot merge', async () => {
    server.pulls[0]!.blocked = 'You need one approval';
    expect(await git('pulls.pull', { id: '1' })).toMatchObject({ merges: 'blocked', why: 'You need one approval' });
    server.pulls[0]!.blocked = undefined;
    server.userToken = false;
    await expect(git('pulls.merge', { id: '1' })).rejects.toThrow('Use a token of a user');
  });
});
