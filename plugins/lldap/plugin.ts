import { definePlugin, HostError, HttpError, type Lab, signIn, stat } from '@labstead/sdk';
import { pageAt } from '../_media/api.ts';

const id = 'lldap';
const query = '{ users { id } groups { id } }';

interface Answer {
  data?: { users: { id: string }[]; groups: { id: number }[] };
  errors?: { message: string }[];
}

async function ask(lab: Lab<any, any, any>) {
  const { data, errors } = await lab.post<Answer>('/api/graphql', { query });
  if (!data) throw new HostError('denied', errors?.[0]?.message ?? 'LLDAP does not show its users to this account');
  return data;
}

export default definePlugin({
  id,
  name: 'LLDAP',
  what: 'Users and groups',
  about: 'Shows if LLDAP runs and how many users and groups it has.',
  group: 'Security',
  logo: id,
  popular: 36,
  provides: { signIn, stat },
  finds: {
    images: ['ghcr.io/lldap/lldap', 'lldap/lldap', 'nitnelave/lldap'],
    charts: ['lldap'],
    port: 17170,
    probe: { path: '/', contains: '<title>LLDAP Administration</title>' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:17170' },
      user: { type: 'text', label: 'User name', default: 'labstead' },
      password: { type: 'secret', label: 'Password' },
    },
    session: async (lab) => {
      const body = { username: lab.config.user, password: lab.secret('password') };
      const { token } = await lab.post<{ token: string }>('/auth/simple/login', body).catch((error: unknown) => {
        if (error instanceof HttpError && error.status === 401)
          throw new HostError('login', 'The user name or password is wrong');
        throw error;
      });
      return { headers: { Authorization: `Bearer ${token}` }, ttl: '12h' };
    },
    guide: {
      get: 'Create user',
      steps: [
        'Open *Users*, select *Create a user* and choose a password',
        'Open the user and add the group *lldap_strict_readonly*',
      ],
      access: 'Read only, without passwords',
      open: { label: 'Open users', path: '/users' },
      docs: 'https://github.com/lldap/lldap#recommended-architecture',
    },
    test: async (lab) => void (await ask(lab)),
  },
  collect: {
    users: {
      every: '10m',
      gives: ['signIn', 'stat'],
      run: async (lab) => {
        const { users, groups } = await ask(lab);
        const base = { logo: id, link: pageAt(lab, '/') };
        return {
          signIn: { ...base, id, name: lab.connection.name, state: 'running', users: users.length },
          stat: { ...base, id: 'groups', name: 'Groups', value: groups.length, unit: 'groups', order: 1 },
        };
      },
    },
  },
});
