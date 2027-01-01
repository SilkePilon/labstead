import { app, build, change, definePlugin, pullRequest, repo } from '@labstead/sdk';
import { emailSetting, split } from '../_git/through.ts';
import { ask, at, explain, type Pipeline } from './src/api.ts';
import { collectBuilds, collectChanges, collectPulls, collectRepos, pipelineAt, reposNow } from './src/collect.ts';
import { host, pulls } from './src/host.ts';

export default definePlugin({
  id: 'bitbucket',
  name: 'Bitbucket',
  what: 'Pull requests and pipelines',
  about: 'Shows repositories, pull requests and pipelines of bitbucket.org, and commits changes to apps.',
  group: 'Code',
  logo: 'bitbucket',
  provides: { repo, change, pullRequest, build },
  sees: [app],
  finds: { git: ['bitbucket.org', 'altssh.bitbucket.org'] },
  reach: ['bitbucket.org'],
  connect: {
    fields: {
      email: {
        type: 'text',
        label: 'Email of the account',
        optional: true,
        what: 'Empty for an access token of a repository, project or workspace',
        example: 'alex@example.com',
      },
      token: { type: 'secret', label: 'API token' },
      address: { type: 'address', label: 'API address', default: 'https://api.bitbucket.org' },
    },
    guide: {
      get: 'Create API token',
      steps: [
        'Select *Create API token with scopes*, then *Bitbucket* as the app',
        'Choose *read* and *write* for *repository*, *pullrequest* and *pipeline*',
        'Choose *read:workspace:bitbucket* too, so repositories are found',
        'Select *Create token* and copy it. Enter the email of the account with it',
      ],
      access: 'Repositories of the account',
      why: 'For one repository, create an access token in its settings',
      open: { label: 'Open API tokens', url: 'https://id.atlassian.com/manage-profile/security/api-tokens' },
      docs: 'https://support.atlassian.com/bitbucket-cloud/docs/create-an-api-token/',
    },
    test: async (lab) => {
      const list = await reposNow(lab);
      return {
        name: 'Bitbucket',
        about: [...new Set(list.map(({ full_name }) => full_name.split('/')[0]))].join(', '),
      };
    },
  },
  settings: {
    workspaces: {
      type: 'text',
      label: 'Workspaces',
      optional: true,
      what: 'Needed for an access token of one repository or project',
      example: 'alex, home-lab',
    },
    email: emailSetting,
  },
  collect: {
    repos: { every: '5m', gives: ['repo'], run: async (lab) => ({ repo: await collectRepos(lab) }) },
    pulls: { every: '5m', gives: ['pullRequest'], run: async (lab) => ({ pullRequest: await collectPulls(lab) }) },
    changes: { every: '5m', gives: ['change'], run: async (lab) => ({ change: await collectChanges(lab) }) },
    builds: { every: '5m', gives: ['build'], run: async (lab) => ({ build: await collectBuilds(lab) }) },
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
      when: { state: ['failed', 'succeeded'] },
      run: async (lab, { item }) => {
        const { repo: name, id } = split(item.id, '/');
        try {
          const { target } = await ask<Pipeline>(lab, pipelineAt(name, id));
          await ask(lab, at(name, '/pipelines'), { method: 'POST', json: { target } });
        } catch (error) {
          throw explain(error);
        }
        lab.refresh('builds');
      },
    },
    cancel: {
      on: 'build',
      when: { state: ['running', 'scheduled'] },
      run: async (lab, { item }) => {
        const { repo: name, id } = split(item.id, '/');
        await ask(lab, pipelineAt(name, id, '/stopPipeline'), { method: 'POST' }).catch((error: unknown) => {
          throw explain(error);
        });
        lab.refresh('builds');
      },
    },
  },
  git: host,
});
