import { build, change, definePlugin, event, HttpError, pullRequest, repo } from '@labstead/sdk';
import { at } from './src/api.ts';
import { collectBuilds, collectChanges, collectPulls, collectReleases, collectRepos, forget } from './src/collect.ts';
import { host, pulls } from './src/host.ts';

const split = (id: string, mark: string) => {
  const place = id.lastIndexOf(mark);
  return { repo: id.slice(0, place), id: id.slice(place + 1) };
};

export default definePlugin({
  id: 'forgejo',
  name: 'Forgejo',
  what: 'Builds and pull requests',
  about:
    'Shows repositories, pull requests and builds, and commits changes to apps. Works with Forgejo, Gitea and Codeberg.',
  group: 'Code',
  logo: 'forgejo',
  provides: { repo, change, pullRequest, build, event },
  finds: [
    { name: 'Codeberg', logo: 'codeberg', git: ['codeberg.org'] },
    {
      name: 'Forgejo',
      images: ['codeberg.org/forgejo/forgejo', 'code.forgejo.org/forgejo/forgejo', 'data.forgejo.org/forgejo/forgejo'],
      charts: ['forgejo'],
      port: 3000,
      probe: { path: '/api/forgejo/v1/version', contains: '"version"' },
    },
    {
      name: 'Gitea',
      logo: 'gitea',
      git: ['gitea.com'],
      images: ['gitea/gitea', 'docker.gitea.com/gitea', 'ghcr.io/go-gitea/gitea'],
      charts: ['gitea'],
      port: 3000,
      probe: { path: '/api/v1/settings/api', contains: '"default_git_trees_per_page"' },
    },
    {
      name: 'Forgejo or Gitea',
      port: 3000,
      probe: { path: '/api/v1/version', status: [401, 403], contains: 'Only signed in user is allowed to call APIs' },
    },
  ],
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'https://git.example.com' },
      token: { type: 'secret', label: 'Access token' },
    },
    headers: { Authorization: 'token {token}' },
    guide: {
      get: 'Get access token',
      steps: [
        'Open *Settings*, then *Applications*',
        'Enter a name and choose *Read and write* for *repository*',
        'Choose *Read* for *user*, then select *Generate token*',
        'Copy the token. It is only shown once',
      ],
      access: 'Repositories of the account',
      open: { label: 'Open settings', path: '/user/settings/applications' },
      docs: 'https://forgejo.org/docs/latest/user/authentication/token-scope/',
    },
    test: async (lab) => {
      const { version } = await lab.get<{ version: string }>('/api/v1/version');
      await lab.get('/api/v1/user/repos', { query: { limit: 1 } });
      const product = version.includes('gitea-') ? 'Forgejo' : 'Gitea';
      return { name: product, version: version.replace(/\+.*$/, '') };
    },
  },
  collect: {
    repos: { every: '2m', gives: ['repo'], run: async (lab) => ({ repo: await collectRepos(lab) }) },
    pulls: { every: '1m', gives: ['pullRequest'], run: async (lab) => ({ pullRequest: await collectPulls(lab) }) },
    changes: { every: '2m', gives: ['change'], run: async (lab) => ({ change: await collectChanges(lab) }) },
    builds: { every: '1m', gives: ['build'], run: async (lab) => ({ build: await collectBuilds(lab) }) },
    releases: { every: '30m', gives: ['event'], run: async (lab) => ({ event: await collectReleases(lab) }) },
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
        await lab.post(at(repo, `/actions/runs/${id}/rerun`)).catch((error: unknown) => {
          if (error instanceof HttpError && error.status === 404) throw new Error('This version cannot retry a build');
          throw error;
        });
        lab.refresh('builds');
      },
    },
    cancel: {
      on: 'build',
      when: { state: ['running', 'scheduled'] },
      run: async (lab, { item }) => {
        const { repo, id } = split(item.id, '/');
        await lab.post(at(repo, `/actions/runs/${id}/cancel`));
        lab.refresh('builds');
      },
    },
  },
  git: host,
});
