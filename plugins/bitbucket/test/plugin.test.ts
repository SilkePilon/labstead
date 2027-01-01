import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { forgeWorld } from '../../_git/test/forge-world.ts';
import { gitList, type World } from '../../_git/test/list.ts';
import { closeBuilder } from '../../_git/test/seed.ts';
import { FakeBitbucket } from './fake.ts';

const options = (email?: string) => ({
  ...{ plugin: 'bitbucket', repo: 'alex/home', empty: 'alex/empty', author: 'Alex' },
  fields: (address: string, token: string) => ({ address, token, ...(email ? { email } : {}) }),
  addresses: () => [
    'https://alex@bitbucket.org/alex/home.git',
    'git@bitbucket.org:alex/home.git',
    'ssh://git@altssh.bitbucket.org:443/alex/home.git',
  ],
  unknown: () => 'https://bitbucket.org/alex/none.git',
});
afterAll(closeBuilder);

gitList('Bitbucket', { pulls: true, open: forgeWorld(new FakeBitbucket(), options('alex@example.com')) });

describe('Bitbucket', () => {
  const bitbucket = new FakeBitbucket();
  const uuid = '{5f0c7f6e-0b1c-4d0c-9c52-0a1b2c3d4e5f}';
  let world: World;
  beforeAll(async () => {
    world = await forgeWorld(bitbucket, options())();
  });
  afterAll(() => world.close());
  const git = <T>(what: string, args: object) =>
    world.stage.call(['git', ...what.split('.')], [{ repo: 'alex/home', ...args }]) as Promise<T>;

  it('shows repositories, pull requests, changes and pipelines', async () => {
    const files = [{ path: 'README.md', before: '# Home\n', text: '# Lab\n' }];
    await git('commit', { branch: 'labstead/one', from: 'main', message: 'Change', files });
    const { id } = await git<{ id: string }>('pulls.propose', {
      branch: 'labstead/one',
      into: 'main',
      title: 'Change',
      text: '',
    });
    bitbucket.statuses = ['SUCCESSFUL', 'INPROGRESS'];
    const target = {
      type: 'pipeline_ref_target',
      ref_type: 'branch',
      ref_name: 'main',
      commit: { hash: 'a'.repeat(40) },
    };
    bitbucket.pipelines = [
      {
        ...{ type: 'pipeline', uuid, build_number: 7, target },
        ...{ created_on: '2027-01-01T01:00:00Z', completed_on: '2027-01-01T01:02:00Z' },
        state: {
          type: 'pipeline_state_completed',
          name: 'COMPLETED',
          result: { type: 'pipeline_state_completed_failed', name: 'FAILED' },
        },
      },
    ];
    for (const { collector, error, problems } of await world.stage.collectAll())
      expect([collector, error, problems]).toEqual([collector, undefined, []]);
    expect(world.stage.one('repo', 'alex/home')).toMatchObject({ branch: 'main', private: true });
    expect(world.stage.all('pullRequest')).toMatchObject([
      { id: `alex/home#${id}`, state: 'pending', checks: 'running', author: 'Alex', into: 'main' },
    ]);
    expect(world.stage.all('change')).toMatchObject([{ name: 'First', author: 'Sam', repo: 'alex/home' }]);
    expect(world.stage.all('build')).toMatchObject([{ state: 'failed', took: 120_000, branch: 'main' }]);
    await world.stage.act('retry', `alex/home/${uuid}`);
    expect(bitbucket.answers.at(-1)).toMatchObject({ method: 'POST', json: { target } });
    bitbucket.pull('alex/home', id)!.blocked = 'yes';
    expect(await git('pulls.pull', { id })).toMatchObject({ merges: 'blocked', why: 'A merge check is not met' });
  });
  it('names the workspaces it can open', async () => {
    expect(await world.stage.test()).toEqual({ name: 'Bitbucket', about: 'alex' });
  });
});
