import { definePlugin, type Lab, route, signIn } from '@labstead/sdk';
import { pageAt } from '../_media/api.ts';
import { isBefore3, type Page, readPage, userPath } from './src/api.ts';
import { readApps, readSignIns, readUsers } from './src/read.ts';

const id = 'pocket-id';
const NOBODY = '00000000-0000-4000-8000-000000000000';
const actions = ['disableUser', 'enableUser'];

const readVersion = async (lab: Lab<any, any, any>) =>
  (await lab.get<{ currentVersion?: string }>('/api/version/current', { ok: [401, 403, 404] })).currentVersion;

async function mayChangeUsers(lab: Lab<any, any, any>): Promise<boolean> {
  if (isBefore3()) return false;
  const { status } = await lab.fetch(userPath(NOBODY), { method: 'PATCH', json: {} });
  return status === 404;
}

async function setDisabled(lab: Lab<any, any, any>, name: string, isDisabled: boolean): Promise<void> {
  const { data }: Page<{ id: string; username: string }> = await readPage(lab, 'users', {
    filters: { username: [name] },
  });
  const found = data.find(({ username }) => username === name);
  if (!found) throw new Error(`There is no user ${name}`);
  await lab.patch(userPath(found.id), { disabled: isDisabled });
  lab.refresh('status');
}

export default definePlugin({
  id,
  name: 'Pocket ID',
  what: 'Users, sign-ins and apps behind a sign-in',
  about: 'Shows how many people sign in, how many users there are, and which apps use Pocket ID.',
  group: 'Security',
  logo: 'pocket-id',
  popular: 37,
  provides: { signIn, route },
  finds: {
    images: ['ghcr.io/pocket-id/pocket-id', 'pocketid/pocket-id'],
    charts: ['pocket-id'],
    port: 1411,
    probe: { path: '/api/application-configuration', contains: '"allowUserSignups"' },
    unlock: [{ field: 'key', env: 'STATIC_API_KEY' }],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'https://id.example.com' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { 'X-API-Key': '{key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Sign in as administrator and open *API Keys*',
        'Add a key with *users:read*, *clients:read* and *audit-logs:read*',
        'Copy the key',
      ],
      access: 'Read only, for users, apps and the audit log',
      open: { label: 'Open API keys', path: '/settings/admin/api-keys' },
      docs: 'https://pocket-id.org/docs/api',
    },
    test: async (lab) => {
      await readPage(lab, 'users', { limit: 1 });
      await readPage(lab, 'log', { limit: 1 });
      const [version, isAllowed] = await Promise.all([readVersion(lab), mayChangeUsers(lab)]);
      return { version, cannot: isAllowed ? [] : actions };
    },
  },
  collect: {
    status: {
      every: '1m',
      gives: ['signIn'],
      run: async (lab) => {
        const users = await readUsers(lab);
        const [total, version] = await Promise.all([readSignIns(lab), readVersion(lab)]);
        const link = pageAt(lab, '/settings/admin/users');
        const item = { id, name: lab.connection.name, logo: id, link, version, users, signIns: total };
        return { signIn: { ...item, state: 'running' } };
      },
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
  actions: {
    disableUser: { on: 'signIn', run: (lab, { input }) => setDisabled(lab, input.user, true) },
    enableUser: { on: 'signIn', run: (lab, { input }) => setDisabled(lab, input.user, false) },
  },
});
