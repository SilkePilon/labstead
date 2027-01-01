import { build, change, definePlugin, event, HttpError, pullRequest, repo } from '@labstead/sdk';
import { type Any, at, explain, load, send } from './src/api.ts';
import { client } from './src/client.ts';
import { collectBuilds, collectChanges, collectPulls, collectReleases, collectRepos, forget } from './src/collect.ts';
import { host, pulls } from './src/host.ts';

const split = (id: string, mark: string) => {
  const place = id.lastIndexOf(mark);
  return { repo: id.slice(0, place), id: id.slice(place + 1) };
};
const tokenPage = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({
  name: 'Labstead',
  description: 'Shows builds and pull requests, and commits changes to apps',
  expires_in: '366',
  contents: 'write',
  pull_requests: 'write',
  actions: 'write',
  statuses: 'read',
})}`;
const act = async (lab: Any, path: string) => {
  await send(lab, 'POST', path).catch((error: unknown) => {
    throw explain(error);
  });
  lab.refresh('builds');
};

export default definePlugin({
  id: 'github',
  name: 'GitHub',
  what: 'Commits, pull requests and builds',
  about: 'Shows recent changes with their author, pull requests and workflow runs, and commits changes to apps.',
  group: 'Code',
  logo: 'github',
  finds: [
    { git: ['github.com', 'ssh.github.com', { match: '{name}.ghe.com', address: 'https://api.{name}.ghe.com' }] },
    { path: '/api/v3', probe: { path: '/api/v3/meta', header: 'x-github-enterprise-version' } },
  ],
  provides: { repo, change, pullRequest, build, event },
  connect: {
    fields: {
      token: { type: 'secret', label: 'Access token', optional: true },
      address: {
        type: 'address',
        label: 'API address',
        what: 'Only different for GitHub Enterprise Server',
        default: 'https://api.github.com',
        example: 'https://github.example.com/api/v3',
      },
    },
    headers: { Authorization: 'Bearer {token}', Accept: 'application/vnd.github+json' },
    ...(client
      ? {
          signIn: {
            url: 'https://github.com/login/oauth/authorize',
            token: 'https://github.com/login/oauth/access_token',
            device: 'https://github.com/login/device/code',
            client,
            scopes: ['repo', 'workflow'],
          },
        }
      : {}),
    guide: {
      get: 'Get access token',
      steps: [
        'Open the page below. Name and permissions are filled in',
        'Choose *Only select repositories* and select them',
        'Select *Generate token*, then copy it',
      ],
      access: 'Chosen repositories only',
      why: 'Expires after 366 days or less',
      open: { label: 'Create token', url: tokenPage },
      docs: 'https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens',
    },
    test: async (lab) => {
      try {
        const { login } = await send<{ login: string }>(lab, 'GET', '/user');
        return { name: 'GitHub', about: login };
      } catch (error) {
        if (!(error instanceof HttpError) || error.status !== 401 || !lab.settings.repos) throw error;
        await collectRepos(lab);
        return { name: 'GitHub', about: 'Public repositories', cannot: ['merge', 'close', 'retry', 'cancel'] };
      }
    },
  },
  settings: {
    repos: {
      type: 'text',
      label: 'Repositories',
      optional: true,
      what: 'Only these, separated by commas. Empty for everything the token can open',
      example: 'alex/homelab, alex/site',
    },
  },
  collect: {
    repos: { every: '2m', gives: ['repo'], run: async (lab) => ({ repo: await collectRepos(lab) }) },
    pulls: { every: '2m', gives: ['pullRequest'], run: async (lab) => ({ pullRequest: await collectPulls(lab) }) },
    changes: { every: '5m', gives: ['change'], run: async (lab) => ({ change: await collectChanges(lab) }) },
    builds: { every: '2m', gives: ['build'], run: async (lab) => ({ build: await collectBuilds(lab) }) },
    releases: { every: '1h', gives: ['event'], run: async (lab) => ({ event: await collectReleases(lab) }) },
  },
  actions: {
    merge: {
      on: 'pullRequest',
      when: { state: ['pending'] },
      run: async (lab, { item }) => {
        const { commit } = await pulls.merge(lab, split(item.id, '#'));
        forget();
        lab.refresh();
        return { commit };
      },
    },
    close: {
      on: 'pullRequest',
      when: { state: ['pending'] },
      run: async (lab, { item }) => {
        await pulls.close(lab, split(item.id, '#'));
        forget();
        lab.refresh();
      },
    },
    retry: {
      on: 'build',
      when: { state: ['failed', 'succeeded'] },
      run: async (lab, { item }) => {
        const { repo, id } = split(item.id, '/');
        await act(lab, at(repo, `/actions/runs/${id}/${item.state === 'failed' ? 'rerun-failed-jobs' : 'rerun'}`));
      },
    },
    cancel: {
      on: 'build',
      when: { state: ['running', 'scheduled'] },
      run: async (lab, { item }) => {
        const { repo, id } = split(item.id, '/');
        await act(lab, at(repo, `/actions/runs/${id}/cancel`));
      },
    },
  },
  questions: {
    limit: {
      what: 'Requests left for the GitHub API in this hour',
      output: { left: { type: 'count' }, of: { type: 'count' }, resetsAt: { type: 'time' } },
      run: async (lab) => {
        type Limit = { resources: { core: { limit: number; remaining: number; reset: number } } };
        const { core } = (await load<Limit>(lab, '/rate_limit')).resources;
        return { left: core.remaining, of: core.limit, resetsAt: core.reset * 1000 };
      },
    },
  },
  git: host,
});
