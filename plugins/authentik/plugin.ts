import { definePlugin, HostError, HttpError, route, signIn } from '@labstead/sdk';
import { pageAt } from '../_media/api.ts';
import { attemptsOf } from '../_signin/tally.ts';
import { api } from './src/api.ts';
import { readPast, readTotals } from './src/attempts.ts';
import { readPeople, setActive } from './src/people.ts';
import { readApps } from './src/routes.ts';
import { readState } from './src/state.ts';
import { MAKE_TOKEN } from './src/token.ts';

const id = 'authentik';

interface Me {
  user: { pk: number };
}

const tellWrongToken = (error: unknown): never => {
  if (error instanceof HttpError && error.status === 403) throw new HostError('login', 'The token is wrong or expired');
  throw error;
};

export default definePlugin({
  id,
  name: 'authentik',
  what: 'Users, sign-ins and apps behind a sign-in',
  about:
    'Shows sign-ins, failed sign-ins, users without two-step login, and if the workers and outposts of authentik run.',
  group: 'Security',
  logo: 'authentik',
  popular: 45,
  provides: { signIn, route },
  finds: {
    images: ['ghcr.io/goauthentik/server', 'beryju/authentik'],
    charts: ['authentik'],
    port: 9000,
    probe: { path: '/-/health/live/', header: 'x-powered-by: authentik' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'https://auth.example.com' },
      token: { type: 'secret', label: 'API token' },
    },
    headers: { Authorization: 'Bearer {token}' },
    guide: {
      get: 'Create API token',
      steps: [
        'Run the command below next to authentik, it makes a user that can only read',
        'In the *Admin interface*, open *Directory*, then *Tokens and App passwords*',
        'Copy the token *labstead*',
      ],
      access: 'Read only, for users, events, apps and outposts',
      commands: [{ label: 'Create user and token', text: MAKE_TOKEN }],
      open: { label: 'Open tokens', path: '/if/admin/#/core/tokens' },
      docs: 'https://docs.goauthentik.io/users-sources/access-control/manage_permissions/',
    },
    test: async (lab) => {
      const [{ user }, { version_current: version }] = await Promise.all([
        lab.get<Me>(api('core/users/me/')).catch(tellWrongToken),
        lab.get<{ version_current: string }>(api('admin/version/')),
      ]);
      await lab.get(api('events/events/'), { query: { page_size: 1 } });
      const about = await lab.fetch(api(`core/users/${user.pk}/`), { method: 'OPTIONS' });
      const { actions } = await about.json<{ actions?: unknown }>();
      return { version, cannot: actions ? [] : ['disableUser', 'enableUser'] };
    },
  },
  collect: {
    state: {
      every: '1m',
      gives: ['signIn'],
      run: async (lab) => {
        const [state, totals] = await Promise.all([readState(lab), readTotals(lab)]);
        const link = pageAt(lab, '/if/admin/');
        return { signIn: { id, name: lab.connection.name, logo: id, link, ...state, ...attemptsOf(totals) } };
      },
    },
    people: {
      every: '1h',
      gives: ['signIn'],
      details: true,
      run: async (lab) => ({ signIn: { id, ...(await readPeople(lab)) } as never }),
    },
    apps: {
      every: '30m',
      gives: ['signIn', 'route'],
      details: true,
      run: async (lab) => {
        const { apps, hosts } = await readApps(lab);
        return {
          signIn: { id, apps } as never,
          route: hosts.map((host) => ({ id: host, host, protection: 'single' })) as never,
        };
      },
    },
  },
  history: { on: ['signIn'], read: (lab, { field }) => readPast(lab, field) },
  actions: {
    disableUser: { on: 'signIn', run: (lab, { input }) => setActive(lab, input.user, false) },
    enableUser: { on: 'signIn', run: (lab, { input }) => setActive(lab, input.user, true) },
  },
});
