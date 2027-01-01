import { definePlugin, route, signIn } from '@labstead/sdk';
import { pageAt } from '../_media/api.ts';
import { attemptsOf } from '../_signin/tally.ts';
import { signIn as openSession, tellMissingScope } from './src/api.ts';
import { readApps } from './src/apps.ts';
import { isSaving, readPast, readTotals } from './src/attempts.ts';
import { mayManage, readPeople, setEnabled } from './src/people.ts';

const id = 'keycloak';

export default definePlugin({
  id,
  name: 'Keycloak',
  what: 'Users, sign-ins and apps of a realm',
  about: 'Shows sign-ins, failed sign-ins, users without two-step login, and which apps use a realm.',
  group: 'Security',
  logo: id,
  popular: 31,
  provides: { signIn, route },
  finds: {
    images: ['quay.io/keycloak/keycloak', 'keycloak/keycloak', 'bitnami/keycloak'],
    charts: ['keycloak', 'keycloakx'],
    port: 8080,
    probe: { path: '/realms/master', contains: '"realm":"master"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'https://auth.example.com' },
      realm: { type: 'text', label: 'Realm', example: 'home' },
      client: { type: 'text', label: 'Client ID', default: 'labstead' },
      secret: { type: 'secret', label: 'Client secret' },
    },
    session: openSession,
    guide: {
      get: 'Create client',
      steps: [
        'Create a client with *Client authentication* and *Service accounts roles*',
        'In *Service accounts roles*: *view-users*, *view-events* and *view-clients*',
        'From 26.8, in *Client scopes*: add *kc-admin-api* as *Default*',
        'In *Credentials*: copy the *Client secret*',
      ],
      access: 'Read only, for one realm',
      open: { label: 'Open Keycloak', path: '/admin/' },
      docs: 'https://www.keycloak.org/docs/latest/server_admin/#_service_accounts',
    },
    test: async (lab) => {
      const saves = await isSaving(lab).catch(tellMissingScope);
      const isManager = await mayManage(lab);
      return {
        about: saves ? undefined : 'No sign-ins, "Save events" is off in the realm',
        cannot: isManager ? [] : ['disableUser', 'enableUser'],
      };
    },
  },
  collect: {
    state: {
      every: '1m',
      gives: ['signIn'],
      run: async (lab) => {
        const counted = (await isSaving(lab)) ? attemptsOf(await readTotals(lab)) : {};
        const link = pageAt(lab, `/admin/master/console/#/${encodeURIComponent(lab.config.realm)}`);
        return { signIn: { id, name: lab.connection.name, logo: id, link, state: 'running', ...counted } };
      },
    },
    people: {
      every: '2h',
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
    disableUser: { on: 'signIn', run: (lab, { input }) => setEnabled(lab, input.user, false) },
    enableUser: { on: 'signIn', run: (lab, { input }) => setEnabled(lab, input.user, true) },
  },
});
