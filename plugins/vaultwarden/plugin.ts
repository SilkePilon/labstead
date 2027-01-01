import { app, type Draft, definePlugin, HostError, HttpError, stat } from '@labstead/sdk';
import { type Any, DAY, MINUTE, pageAt, type Row, timeOf } from '../_media/api.ts';

const gone = new Set(['refused', 'connect', 'timeout', 'service', 'answer']);
const ACTIVE_DAYS = 30;
const INVITED = 1;
const SIGNED_IN = 15 * MINUTE;
const isBusy = (error: unknown) => error instanceof HostError && error.code === 'limit';
const noToken = (error: unknown) => error instanceof HostError && error.code === 'input';

async function readState(lab: Any): Promise<Draft<typeof app>> {
  const address = new URL(pageAt(lab, '/'));
  const port = address.port || (address.protocol === 'https:' ? '443' : '80');
  const base = {
    id: 'vaultwarden',
    name: 'Vaultwarden',
    logo: 'vaultwarden',
    link: address.href,
    addresses: [`${address.hostname}:${port}`],
    category: 'Security',
    about: 'Passwords',
  };
  try {
    await lab.get('/alive');
    return { ...base, state: 'running', version: await lab.get<string>('/api/version') };
  } catch (error) {
    if (error instanceof HostError && gone.has(error.code)) return { ...base, state: 'down', problem: error.message };
    throw error;
  }
}

let signedInAt = 0;
async function signIn(lab: Any) {
  if (Date.now() - signedInAt < SIGNED_IN) return;
  await lab.post('/admin', undefined, { form: { token: lab.secret('token') } }).catch((error: unknown) => {
    if (error instanceof HttpError) {
      if (error.status === 401) throw new HostError('login', 'The admin token is wrong');
      if (error.status === 404) throw new Error('The admin page of Vaultwarden is off');
      if (error.status === 429) throw new HostError('limit', 'Vaultwarden allows 3 sign-ins in 5 minutes');
    }
    throw error;
  });
  signedInAt = Date.now();
}

async function collectUsers(lab: Any): Promise<Draft<typeof stat>[]> {
  const isOpen = await signIn(lab).then(
    () => true,
    (error: unknown) => {
      if (noToken(error)) return false;
      throw error;
    },
  );
  if (!isOpen) return [];
  const people = (await lab.get<Row[]>('/admin/users')).map(
    ({ _status, userEnabled, twoFactorEnabled, lastActive }) => ({
      isUsed: _status !== INVITED && userEnabled,
      isSafe: twoFactorEnabled === true,
      lastAt:
        timeOf(
          String(lastActive ?? '')
            .replace(' ', 'T')
            .replace(' ', ''),
        ) ?? 0,
    }),
  );
  const used = people.filter(({ isUsed }) => isUsed);
  const link = pageAt(lab, '/admin/users/overview');
  const active = used.filter(({ lastAt }) => lastAt > Date.now() - ACTIVE_DAYS * DAY).length;
  const unsafe = used.filter(({ isSafe }) => !isSafe).length;
  const app = 'vaultwarden';
  return [
    { id: 'users', name: 'Users', value: used.length, unit: 'users', order: 1, link, app },
    { id: 'unsafe', name: 'Without two-step login', value: unsafe, unit: 'users', order: 2, link, app },
    { id: 'active', name: `Active in ${ACTIVE_DAYS} days`, value: active, unit: 'users', order: 3, link, app },
  ];
}

export default definePlugin({
  id: 'vaultwarden',
  name: 'Vaultwarden',
  what: 'State, version and users without two-step login',
  about:
    'Shows if Vaultwarden answers. With the admin token also the number of users. Never shows anything from a vault.',
  group: 'Security',
  popular: 75,
  logo: 'vaultwarden',
  provides: { app, stat },
  finds: {
    images: ['vaultwarden/server', 'ghcr.io/dani-garcia/vaultwarden', 'bitwardenrs/server'],
    charts: ['vaultwarden'],
    port: 80,
    probe: { path: '/api/config', contains: '"name":"Vaultwarden"' },
    unlock: [{ field: 'token', env: 'ADMIN_TOKEN', pattern: '^(?!\\$argon2)(.+)$' }],
  },
  connect: {
    cookies: true,
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8222' },
      token: { type: 'secret', label: 'Admin token', optional: true },
    },
    guide: {
      get: 'About the token',
      steps: [
        'Leave it empty to only see the state and version',
        'With it, the site also counts users and users without two-step login',
        'Enter the text that opens the page */admin*, not the hash with $argon2',
      ],
      access: 'Settings and accounts, but not vaults',
      wide: true,
      why: 'This token can delete users and change all settings. There is no smaller one',
      open: { label: 'Open admin', path: '/admin' },
      docs: 'https://github.com/dani-garcia/vaultwarden/wiki/Enabling-admin-page',
    },
    test: async (lab) => {
      const { server } = await lab.get<Row>('/api/config');
      if (server?.name !== 'Vaultwarden') throw new Error('There is no Vaultwarden at this address');
      await signIn(lab).catch((error: unknown) => {
        if (!noToken(error) && !isBusy(error)) throw error;
      });
      return { version: await lab.get<string>('/api/version') };
    },
  },
  collect: {
    state: { every: '1m', gives: ['app'], run: async (lab) => ({ app: await readState(lab) }) },
    users: { every: '6h', gives: ['stat'], run: async (lab) => ({ stat: await collectUsers(lab) }) },
  },
});
