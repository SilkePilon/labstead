import { app, change, definePlugin, HttpError, repo } from '@labstead/sdk';
import { collectRepos, pathsOf } from './src/collect.ts';
import { host, ownPlace, softwareOf } from './src/host.ts';

export default definePlugin({
  id: 'git',
  name: 'Git',
  what: 'Commits on any git server',
  about:
    'Reads repositories and commits changes to apps on servers without an own plugin, such as Gogs, GitBucket, OneDev, Soft Serve, cgit or a bare repository over SSH.',
  group: 'Code',
  logo: 'git',
  provides: { repo, change },
  sees: [app],
  finds: [
    { git: ['*'] },
    {
      name: 'Gogs',
      logo: 'gogs',
      images: ['gogs/gogs'],
      charts: ['gogs'],
      port: 3000,
      probe: { path: '/', header: 'set-cookie: i_like_gogs' },
    },
    {
      name: 'GitBucket',
      logo: 'gitbucket',
      images: ['gitbucket/gitbucket'],
      port: 8080,
      probe: { path: '/signin', contains: '/assets/common/css/gitbucket.css' },
    },
    {
      name: 'OneDev',
      logo: 'onedev',
      images: ['1dev/server'],
      charts: ['onedev'],
      port: 6610,
      probe: { path: '/~api/projects', status: [401], header: 'www-authenticate: OneDev' },
    },
    { name: 'Soft Serve', images: ['charmcli/soft-serve', 'charmbracelet/soft-serve'], port: 23232 },
  ],
  connect: {
    fields: {
      address: {
        type: 'address',
        label: 'Address',
        what: 'The server, or one repository',
        example: 'ssh://git@git.example.com/srv/home.git',
      },
      user: { type: 'text', label: 'User', optional: true, what: 'For HTTPS' },
      key: {
        type: 'secret',
        label: 'Key or token',
        optional: true,
        what: 'A private key for SSH, a token or password for HTTPS',
      },
      passphrase: { type: 'secret', label: 'Passphrase of the key', optional: true },
    },
    basic: { user: '{user}', password: '{key}' },
    guide: {
      get: 'Create key or token',
      steps: [
        'Use an account that may only write to the repositories of the apps',
        'HTTPS: create a token in the settings of the account, or use its password',
        'SSH: run the command below and add *labstead.pub* to the account or server',
        'Paste the content of the file *labstead* here',
      ],
      access: 'Repositories of the account',
      commands: [{ label: 'Key for SSH', text: 'ssh-keygen -t ed25519 -N "" -C labstead -f labstead' }],
      docs: 'https://git-scm.com/book/en/v2/Git-on-the-Server-The-Protocols',
    },
    test: async (lab) => {
      const own = ownPlace(lab);
      if (!own) throw new Error('The address is not complete');
      const software = await softwareOf(lab).catch((error: unknown) => {
        if (error instanceof HttpError) return undefined;
        throw error;
      });
      const paths = await pathsOf(lab);
      const found = await Promise.all(paths.slice(0, 5).map((path) => lab.repo.look({ repo: path })));
      if (own.path && !found[0]) throw new Error(`There is no repository ${own.path}`);
      if (!paths.length && !own.web) await lab.repo.look({ repo: 'labstead-check' });
      const open = paths.slice(0, 5).filter((_, index) => found[index]);
      if (paths.length && !open.length) throw new Error(`This login cannot open ${paths[0]}`);
      return { name: software?.name ?? own.host, ...(open.length ? { about: open.slice(0, 3).join(', ') } : {}) };
    },
  },
  settings: {
    repos: {
      type: 'text',
      label: 'Repositories',
      optional: true,
      what: 'More than the ones the apps come from, separated by commas',
      example: 'alex/homelab, alex/site',
    },
    email: {
      type: 'text',
      label: 'Email of the author',
      optional: true,
      what: 'Some servers only accept commits with the address of a known account',
      example: 'alex@example.com',
    },
  },
  collect: {
    repos: { every: '2m', gives: ['repo', 'change'], run: collectRepos },
  },
  git: host,
});
