import { openPlugin } from '@labstead/kit/test';
import { describe, expect, it } from 'vitest';

const repository = {
  full_name: 'alex/site',
  html_url: 'https://git.example.com/alex/site',
  default_branch: 'main',
  private: false,
  archived: false,
  empty: false,
  has_actions: true,
  updated_at: new Date().toISOString(),
  open_pr_counter: 0,
  release_counter: 1,
};
const runs = '/api/v1/repos/alex/site/actions/runs';
const open = (list: object[]) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { address: 'https://git.example.com', token: 'key' },
    answers: {
      'GET /api/v1/user/repos': [repository],
      [`GET ${runs}?limit=10`]: { total_count: list.length, workflow_runs: list },
      'GET /api/v1/repos/alex/site/releases': [
        {
          id: 4,
          name: 'Second',
          tag_name: 'v1.2.0',
          html_url: 'https://git.example.com/alex/site/releases/tag/v1.2.0',
          published_at: new Date(Date.now() - 1000).toISOString(),
        },
      ],
      [`POST ${runs}/12/rerun`]: '',
      [`POST ${runs}/13/cancel`]: '',
    },
  });

describe('builds', () => {
  it('reads the runs of Forgejo', async () => {
    await using plugin = await open([
      {
        id: 12,
        title: 'Update nginx',
        workflow_id: 'build.yaml',
        status: 'failure',
        prettyref: 'main',
        commit_sha: 'a1',
        html_url: 'https://git.example.com/alex/site/actions/runs/3',
        created: '2027-01-01T01:00:00Z',
        started: '2027-01-01T01:00:10Z',
        stopped: '2027-01-01T01:01:10Z',
      },
      {
        id: 13,
        title: '',
        workflow_id: 'test.yaml',
        status: 'running',
        html_url: 'https://git.example.com/alex/site/actions/runs/4',
        created: '2027-01-01T02:00:00Z',
        started: '2027-01-01T02:00:10Z',
        stopped: '0001-01-01T00:00:00Z',
      },
      { id: 14, title: 'Nothing', status: 'skipped', html_url: 'https://git.example.com/alex/site/actions/runs/5' },
    ]);
    const { build } = await plugin.collect('builds');
    expect(build).toMatchObject([
      { id: 'alex/site/12', name: 'Update nginx', state: 'failed', took: 60_000, repo: 'alex/site', branch: 'main' },
      { id: 'alex/site/13', name: 'test.yaml', state: 'running' },
    ]);
    expect(build![1]!.took).toBeUndefined();
    await plugin.act('retry', 'alex/site/12');
    await plugin.act('cancel', 'alex/site/13');
    expect(plugin.changes.map(({ path }) => path)).toEqual([`${runs}/12/rerun`, `${runs}/13/cancel`]);
  });

  it('reads the runs of Gitea', async () => {
    await using plugin = await open([
      {
        id: 7,
        display_title: 'Update nginx',
        path: 'build.yaml@refs/heads/main',
        status: 'completed',
        conclusion: 'success',
        head_branch: 'main',
        head_sha: 'b2',
        html_url: 'https://git.example.com/alex/site/actions/runs/7',
        started_at: '2027-01-01T01:00:10Z',
        completed_at: '2027-01-01T01:00:40Z',
      },
      { id: 8, display_title: 'Next', status: 'queued', html_url: 'https://git.example.com/alex/site/actions/runs/8' },
    ]);
    const { build } = await plugin.collect('builds');
    expect(build).toMatchObject([
      { name: 'Update nginx', state: 'succeeded', took: 30_000, commit: 'b2' },
      { name: 'Next', state: 'scheduled' },
    ]);
  });

  it('shows new releases as events', async () => {
    await using plugin = await open([]);
    expect((await plugin.collect('releases')).event).toMatchObject([
      { name: 'site v1.2.0', reason: 'Release published' },
    ]);
  });
});
