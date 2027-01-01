import { type Draft, definePlugin, HostError, HttpError, stat } from '@labstead/sdk';
import { type Any, pageAt } from '../_media/api.ts';

const GB = 1e9;

const optional = <T>(answer: Promise<T>) =>
  answer.catch((error: unknown) => {
    if (error instanceof HostError && error.code === 'denied') return undefined;
    throw error;
  });

async function collect(lab: Any): Promise<Draft<typeof stat>[]> {
  const [{ total, used }, users, shares] = await Promise.all([
    lab.get<{ total: number; used: number }>('/api/usage/'),
    optional(lab.get<unknown[]>('/api/users')),
    optional(lab.get<unknown[] | null>('/api/shares')),
  ]);
  const settings = pageAt(lab, '/settings');
  return [
    {
      id: 'free',
      name: 'Free space',
      value: Math.round((total - used) / GB),
      unit: 'GB',
      order: 1,
      link: pageAt(lab, '/files/'),
    },
    ...(shares === undefined
      ? []
      : [
          {
            id: 'shares',
            name: 'Shares',
            value: shares?.length ?? 0,
            unit: 'shares',
            order: 2,
            link: `${settings}/shares`,
          },
        ]),
    ...(users
      ? [{ id: 'users', name: 'Users', value: users.length, unit: 'users', order: 3, link: `${settings}/users` }]
      : []),
  ];
}

export default definePlugin({
  id: 'filebrowser',
  name: 'File Browser',
  what: 'Free space, shares and users',
  about: 'Shows free space and the number of shares and users. Never shows names of files.',
  group: 'Files',
  popular: 49,
  logo: 'filebrowser',
  provides: { stat },
  finds: [
    {
      images: ['filebrowser/filebrowser'],
      charts: ['filebrowser'],
      port: 80,
      probe: { path: '/', contains: 'window.FileBrowser' },
    },
    { images: ['hurlenko/filebrowser'], port: 8080, probe: { path: '/', contains: 'window.FileBrowser' } },
  ],
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8080' },
      user: { type: 'text', label: 'User name' },
      password: { type: 'secret', label: 'Password' },
    },
    guide: {
      get: 'About the account',
      steps: [
        'Open *Settings*, then *User Management* and select *New*',
        'Enter a name and password, and turn off all *Permissions*',
        'To count users and all shares, use an *Administrator*',
      ],
      access: 'Free space, and more with an administrator',
      open: { label: 'Open users', path: '/settings/users' },
      docs: 'https://filebrowser.org/configuration.html',
    },
    session: async (lab) => {
      const token = await lab
        .post<string>('/api/login', { username: lab.config.user, password: lab.secret('password') })
        .catch((error: unknown) => {
          if (error instanceof HttpError && error.status === 403)
            throw new HostError('login', 'The user name or password is wrong');
          throw error;
        });
      return { headers: { 'X-Auth': token }, ttl: '90m' };
    },
    test: async (lab) => {
      const page = await lab.get<string>('/');
      const version = /"Version":"([^"]+)"/.exec(String(page))?.[1];
      await lab.get('/api/usage/');
      return { version: version && /^\d/.test(version) ? version : undefined };
    },
  },
  collect: { counts: { every: '10m', gives: ['stat'], run: async (lab) => ({ stat: await collect(lab) }) } },
});
