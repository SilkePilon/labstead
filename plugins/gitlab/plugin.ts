import { build, change, definePlugin, event, pullRequest, repo } from '@labstead/sdk';
import { at, explain, has } from './src/api.ts';
import { collectBuilds, collectChanges, collectPulls, collectReleases, collectRepos, forget } from './src/collect.ts';
import { host, pulls } from './src/host.ts';

const split = (id: string, mark: string) => {
  const place = id.lastIndexOf(mark);
  return { repo: id.slice(0, place), id: id.slice(place + 1) };
};
const shownDays = 14;

export default definePlugin({
  id: 'gitlab',
  name: 'GitLab',
  what: 'Merge requests and pipelines',
  about:
    'Shows projects, merge requests and pipelines, and commits changes to apps. Works with gitlab.com and own servers.',
  group: 'Code',
  logo: 'gitlab',
  provides: { repo, change, pullRequest, build, event },
  finds: {
    images: ['gitlab/gitlab-ce', 'gitlab/gitlab-ee'],
    charts: ['gitlab'],
    git: ['gitlab.com', { match: 'altssh.gitlab.com', address: 'https://gitlab.com' }],
    port: 80,
    probe: { path: '/api/v4/version', status: [200, 401], header: 'x-gitlab-meta' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'https://gitlab.com' },
      token: { type: 'secret', label: 'Access token' },
    },
    headers: { 'PRIVATE-TOKEN': '{token}' },
    guide: {
      get: 'Get access token',
      steps: [
        'Open the page below. Name and scope are filled in',
        'Choose an expiry date, 365 days at most',
        'Select *Generate token*, then copy it',
      ],
      access: 'All projects of the account',
      why: 'Only the scope api can write, read_api only shows',
      wide: true,
      open: { label: 'Create token', path: '/-/user_settings/personal_access_tokens?name=Labstead&scopes=api' },
      docs: 'https://docs.gitlab.com/user/profile/personal_access_tokens/',
    },
    test: async (lab) => {
      const { version } = await lab.get<{ version: string }>('/api/v4/version');
      const token = await lab
        .get<{ expires_at: string | null; scopes: string[] }>('/api/v4/personal_access_tokens/self')
        .catch((error: unknown) => {
          if (has(error, 400, 403, 404)) return undefined;
          throw error;
        });
      const ends = token?.expires_at ? Date.parse(token.expires_at) : undefined;
      const soon = ends !== undefined && ends - Date.now() < shownDays * 86_400_000;
      return {
        name: 'GitLab',
        version: version.replace(/-.*$/, ''),
        about: soon ? `Token expires on ${token!.expires_at}` : undefined,
        ...(token && !token.scopes.includes('api') ? { cannot: ['merge', 'close', 'retry', 'cancel'] } : {}),
      };
    },
  },
  collect: {
    repos: { every: '2m', gives: ['repo'], run: async (lab) => ({ repo: await collectRepos(lab) }) },
    pulls: { every: '1m', gives: ['pullRequest'], run: async (lab) => ({ pullRequest: await collectPulls(lab) }) },
    changes: { every: '2m', gives: ['change'], run: async (lab) => ({ change: await collectChanges(lab) }) },
    builds: { every: '1m', gives: ['build'], run: async (lab) => ({ build: await collectBuilds(lab) }) },
    releases: { every: '1h', gives: ['event'], run: async (lab) => ({ event: await collectReleases(lab) }) },
  },
  actions: {
    merge: {
      on: 'pullRequest',
      when: { state: ['pending'] },
      run: async (lab, { item }) => {
        const { commit } = await pulls.merge(lab, split(item.id, '!'));
        forget();
        lab.refresh();
        return { commit };
      },
    },
    close: {
      on: 'pullRequest',
      when: { state: ['pending'] },
      run: async (lab, { item }) => {
        await pulls.close(lab, split(item.id, '!'));
        forget();
        lab.refresh();
      },
    },
    retry: {
      on: 'build',
      when: { state: ['failed'] },
      run: async (lab, { item }) => {
        const { repo, id } = split(item.id, '/');
        await lab.post(at(repo, `/pipelines/${id}/retry`)).catch((error: unknown) => {
          throw explain(error);
        });
        lab.refresh('builds');
      },
    },
    cancel: {
      on: 'build',
      when: { state: ['running', 'scheduled'] },
      run: async (lab, { item }) => {
        const { repo, id } = split(item.id, '/');
        await lab.post(at(repo, `/pipelines/${id}/cancel`)).catch((error: unknown) => {
          throw explain(error);
        });
        lab.refresh('builds');
      },
    },
  },
  git: host,
});
