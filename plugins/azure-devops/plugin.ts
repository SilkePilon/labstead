import { build, change, definePlugin, pullRequest, repo } from '@labstead/sdk';
import { emailSetting, split } from '../_git/through.ts';
import { ask, explain, inProject } from './src/api.ts';
import { collectBuilds, collectChanges, collectPulls, collectRepos, reposNow } from './src/collect.ts';
import { host, pulls, selfOf } from './src/host.ts';

export default definePlugin({
  id: 'azure-devops',
  name: 'Azure DevOps',
  what: 'Pull requests and pipelines',
  about:
    'Shows repositories, pull requests and pipelines of an organization, and commits changes to apps. Works with dev.azure.com and Azure DevOps Server.',
  group: 'Code',
  logo: 'azure-devops',
  provides: { repo, change, pullRequest, build },
  finds: {
    git: [
      { match: 'dev.azure.com/{organization}', address: 'https://dev.azure.com/{organization}' },
      { match: 'ssh.dev.azure.com/v3/{organization}', address: 'https://dev.azure.com/{organization}' },
      { match: '{organization}.visualstudio.com', address: 'https://dev.azure.com/{organization}' },
      { match: '*/tfs/{collection}/{project}/_git/{repository}', address: '{origin}/tfs/{collection}' },
      { match: '*/{collection}/{project}/_git/{repository}', address: '{origin}/{collection}' },
    ],
  },
  connect: {
    fields: {
      address: {
        type: 'address',
        label: 'Organization',
        what: 'For an own server, the address of the collection',
        example: 'https://dev.azure.com/alex',
      },
      token: { type: 'secret', label: 'Personal access token' },
    },
    basic: { user: '', password: '{token}' },
    guide: {
      get: 'Create access token',
      steps: [
        'Open user settings, then *Personal access tokens*, and select *+ New Token*',
        'Enter a name, and choose the organization and an expiration date',
        'Choose *Read & write* for *Code* and *Read & execute* for *Build*',
        'Select *Create* and copy the token. It is only shown once',
      ],
      access: 'Repositories of the account',
      why: 'The token ends at the chosen date, one year at most',
      open: { label: 'Open tokens', path: '/_usersSettings/tokens' },
      docs: 'https://learn.microsoft.com/en-us/azure/devops/organizations/accounts/use-personal-access-tokens-to-authenticate',
    },
    test: async (lab) => {
      await reposNow(lab);
      const self = await selfOf(lab).catch(() => undefined);
      return { name: 'Azure DevOps', ...(self?.name ? { about: self.name } : {}) };
    },
  },
  settings: { email: emailSetting },
  collect: {
    repos: { every: '5m', gives: ['repo'], run: async (lab) => ({ repo: await collectRepos(lab) }) },
    pulls: { every: '2m', gives: ['pullRequest'], run: async (lab) => ({ pullRequest: await collectPulls(lab) }) },
    changes: { every: '5m', gives: ['change'], run: async (lab) => ({ change: await collectChanges(lab) }) },
    builds: { every: '2m', gives: ['build'], run: async (lab) => ({ build: await collectBuilds(lab) }) },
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
    retry: {
      on: 'build',
      when: { state: ['failed'] },
      run: async (lab, { item }) => {
        const { repo: project, id } = split(item.id, '/');
        const options = { method: 'PATCH', query: { retry: true }, json: {} };
        await ask(lab, inProject(project, `/build/builds/${id}`), options).catch((error: unknown) => {
          throw explain(error);
        });
        lab.refresh('builds');
      },
    },
    cancel: {
      on: 'build',
      when: { state: ['running', 'scheduled'] },
      run: async (lab, { item }) => {
        const { repo: project, id } = split(item.id, '/');
        const options = { method: 'PATCH', json: { status: 'cancelling' } };
        await ask(lab, inProject(project, `/build/builds/${id}`), options).catch((error: unknown) => {
          throw explain(error);
        });
        lab.refresh('builds');
      },
    },
  },
  git: host,
});
