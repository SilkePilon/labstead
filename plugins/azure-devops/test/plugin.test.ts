import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { forgeWorld } from '../../_git/test/forge-world.ts';
import { gitList, type World } from '../../_git/test/list.ts';
import { closeBuilder } from '../../_git/test/seed.ts';
import { readPath } from '../src/host.ts';
import { FakeAzure } from './fake.ts';

const options = {
  ...{ plugin: 'azure-devops', repo: 'Home Lab/apps', empty: 'Home Lab/empty', author: 'Alex Jansen' },
  fields: (url: string, token: string) => ({ address: `${url}/alex`, token }),
  addresses: (url: string) => [`${url}/alex/Home Lab/_git/apps`.replace('Home Lab/_git/apps', 'Home%20Lab/_git/apps')],
  unknown: (url: string) => `${url}/alex/Home%20Lab/_git/none`,
};
afterAll(closeBuilder);

gitList('Azure DevOps', {
  pulls: true,
  async open() {
    const world = await forgeWorld(new FakeAzure(), options)();
    const url = world.addresses[0]!.replace(/\/Home.*$/, '');
    return { ...world, emptyAddress: `${url}/Home%20Lab/_git/empty` };
  },
});

describe('Azure DevOps', () => {
  it('reads every form of an address', () => {
    const home = { place: 'dev.azure.com/alex', project: 'Home Lab', name: 'apps' };
    for (const address of [
      'https://dev.azure.com/alex/Home%20Lab/_git/apps',
      'https://alex@dev.azure.com/alex/Home%20Lab/_git/apps',
      'git@ssh.dev.azure.com:v3/alex/Home%20Lab/apps',
      'https://alex.visualstudio.com/Home%20Lab/_git/apps',
      'https://alex.visualstudio.com/DefaultCollection/Home%20Lab/_git/apps',
      'https://dev.azure.com/alex/Home%20Lab/_git/_optimized/apps',
    ])
      expect(readPath(address), address).toEqual(home);
    expect(readPath('https://dev.azure.com/alex/_git/apps')).toEqual({ ...home, project: 'apps' });
    expect(readPath('http://code.home.example:8080/tfs/Main/Home/_git/apps')).toEqual({
      ...{ place: 'code.home.example:8080/tfs/main', project: 'Home', name: 'apps' },
    });
    expect(readPath('https://git.example.com/alex/apps.git')).toBeUndefined();
  });

  const azure = new FakeAzure();
  let world: World;
  beforeAll(async () => {
    world = await forgeWorld(azure, options)();
  });
  afterAll(() => world.close());
  const git = <T>(what: string, args: object) =>
    world.stage.call(['git', ...what.split('.')], [{ repo: 'Home Lab/apps', ...args }]) as Promise<T>;

  it('shows repositories, pull requests, changes and builds', async () => {
    const files = [{ path: 'README.md', before: '# Home\n', text: '# Lab\n' }];
    await git('commit', { branch: 'labstead/one', from: 'main', message: 'Change', files });
    await git('pulls.propose', { branch: 'labstead/one', into: 'main', title: 'Change', text: '' });
    azure.policies = [{ status: 'running', type: 'Build' }];
    azure.runs = [
      {
        ...{ id: 41, buildNumber: '20270101.1', status: 'completed', result: 'canceled', definition: { name: 'Lint' } },
        ...{ startTime: '2027-01-01T01:00:00Z', finishTime: '2027-01-01T01:01:00Z', sourceBranch: 'refs/heads/main' },
        ...{ sourceVersion: 'a'.repeat(40), repository: { id: 'id-apps' }, project: { name: 'Home Lab' } },
      },
    ];
    for (const { collector, error, problems } of await world.stage.collectAll())
      expect([collector, error, problems]).toEqual([collector, undefined, []]);
    expect(world.stage.one('repo', 'Home Lab/apps')).toMatchObject({ branch: 'main' });
    expect(world.stage.all('pullRequest')).toMatchObject([{ id: 'Home Lab/apps#1', checks: 'running', into: 'main' }]);
    expect(world.stage.all('change')).toMatchObject([{ name: 'First', author: 'Sam' }]);
    expect(world.stage.all('build')).toMatchObject([
      { name: 'Lint', state: 'failed', problem: 'Canceled', took: 60_000 },
    ]);
    await world.stage.act('retry', 'Home Lab/41');
    expect(azure.answers.at(-1)).toMatchObject({ method: 'PATCH', query: expect.stringContaining('retry=true') });
  });
  it('tells which policy a merge waits for', async () => {
    expect(await git('pulls.pull', { id: '1' })).toMatchObject({
      merges: 'blocked',
      why: 'A build has to succeed first',
    });
    azure.policies = [{ status: 'queued', type: 'Minimum number of reviewers' }];
    await expect(git('pulls.merge', { id: '1' })).rejects.toThrow('A review is required');
  });
});
