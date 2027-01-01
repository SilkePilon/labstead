import { app, change, definePlugin, pullRequest, repo } from '@labstead/sdk';
import { emailSetting, split } from '../_git/through.ts';
import { api } from './src/api.ts';
import { collectChanges, collectPulls, collectRepos, reposNow } from './src/collect.ts';
import { host, pulls } from './src/host.ts';

export default definePlugin({
  id: 'bitbucket-server',
  name: 'Bitbucket Data Center',
  what: 'Repositories and pull requests',
  about: 'Shows repositories and pull requests of an own Bitbucket Data Center or Server, and commits changes to apps.',
  group: 'Code',
  logo: 'bitbucket',
  provides: { repo, change, pullRequest },
  sees: [app],
  finds: {
    images: ['atlassian/bitbucket', 'atlassian/bitbucket-server'],
    charts: ['bitbucket'],
    port: 7990,
    probe: { path: '/rest/api/latest/application-properties', contains: '"displayName":"Bitbucket"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'https://bitbucket.example.com' },
      token: { type: 'secret', label: 'HTTP access token' },
    },
    headers: { Authorization: 'Bearer {token}' },
    guide: {
      get: 'Create access token',
      steps: [
        'Open *Profile picture*, *Manage account*, then *HTTP access tokens*',
        'Select *Create token* and enter a name',
        'Choose *Repository write* as permission and an expiry, then select *Create*',
        'Copy the token. It is only shown once',
      ],
      access: 'Repositories of the account',
      why: 'Tokens of a project or repository work too, but cannot merge',
      open: { label: 'Open tokens', path: '/plugins/servlet/access-tokens/manage' },
      docs: 'https://confluence.atlassian.com/bitbucketserver/http-access-tokens-939515499.html',
    },
    test: async (lab) => {
      const { version, displayName } = await lab.get<{ version: string; displayName: string }>(
        `${api}/application-properties`,
      );
      await lab.get(`${api}/repos`, { query: { limit: 1, permission: 'REPO_READ' } });
      return { name: displayName, version };
    },
  },
  settings: { email: emailSetting },
  collect: {
    repos: { every: '2m', gives: ['repo'], run: async (lab) => ({ repo: await collectRepos(lab) }) },
    pulls: { every: '1m', gives: ['pullRequest'], run: async (lab) => ({ pullRequest: await collectPulls(lab) }) },
    changes: { every: '2m', gives: ['change'], run: async (lab) => ({ change: await collectChanges(lab) }) },
  },
  actions: {
    merge: {
      on: 'pullRequest',
      when: { state: ['pending'] },
      timeout: '2m',
      run: async (lab, { item }) => {
        const { commit } = await pulls.merge(lab, split(item.id, '#'));
        reposNow.forget();
        lab.refresh();
        return { commit };
      },
    },
    close: {
      on: 'pullRequest',
      when: { state: ['pending'] },
      run: async (lab, { item }) => {
        await pulls.close(lab, split(item.id, '#'));
        lab.refresh();
      },
    },
  },
  git: host,
});
