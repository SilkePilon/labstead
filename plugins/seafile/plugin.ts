import { type Draft, definePlugin, folder, HostError, quota, stat } from '@labstead/sdk';
import { type Any, pageAt, type Row, sumOf } from '../_media/api.ts';

const GB = 1e9;
const LARGEST = 50;
const round = (value: number) => Math.round(value * 10) / 10;

interface Library {
  id: string;
  name: string;
  size: number;
  file_count?: number;
  type?: string;
}

const readSystem = (lab: Any) =>
  lab.get<Row>('/api/v2.1/admin/sysinfo/').catch((error: unknown) => {
    if (error instanceof HostError && error.code === 'denied') return undefined;
    throw error;
  });

const rowsOf = (libraries: Library[]) =>
  [...libraries]
    .sort((a, b) => b.size - a.size)
    .slice(0, LARGEST)
    .map(({ name, size, file_count: items }) => ({ name: name || 'Unnamed library', size, items }));

async function collectServer(lab: Any, system: Row) {
  const { repos } = await lab.get<{ repos: Library[] }>('/api/v2.1/admin/libraries/', {
    query: { page: 1, per_page: LARGEST, order_by: 'size' },
  });
  const link = pageAt(lab, '/sys/info/');
  const number = (id: string, name: string, value: number, unit: string, order: number) => ({
    id,
    name,
    value,
    unit,
    order,
    link,
  });
  const stats: Draft<typeof stat>[] = [
    number('files', 'Files', system.total_files_count, 'files', 1),
    number('storage', 'Storage used', round(system.total_storage / GB), 'GB', 2),
    number('libraries', 'Libraries', system.repos_count, 'libraries', 3),
    number('users', 'Users', system.active_users_count, 'users', 4),
    number('devices', 'Connected', system.current_connected_devices_count, 'devices', 5),
  ];
  const all: Draft<typeof folder> = {
    id: 'libraries',
    name: 'Seafile libraries',
    type: 'files',
    size: system.total_storage,
    items: system.total_files_count,
    largest: rowsOf(repos),
    link: pageAt(lab, '/sys/all-libraries/'),
  };
  return { stat: stats, folder: all, quota: [] };
}

async function collectAccount(lab: Any) {
  const [account, libraries] = await Promise.all([
    lab.get<Row>('/api2/account/info/'),
    lab.get<Library[]>('/api2/repos/', { query: { type: 'mine' } }),
  ]);
  const own = libraries.filter(({ type }) => type === 'repo');
  const link = pageAt(lab, '/');
  const stats: Draft<typeof stat>[] = [
    { id: 'storage', name: 'Storage used', value: round(account.usage / GB), unit: 'GB', order: 1, link },
    { id: 'libraries', name: 'Libraries', value: own.length, unit: 'libraries', order: 2, link },
  ];
  const all: Draft<typeof folder> = {
    id: 'libraries',
    name: 'Seafile libraries',
    type: 'files',
    size: sumOf(own.map(({ size }) => size)),
    largest: rowsOf(own),
    link,
  };
  const limit: Draft<typeof quota>[] =
    account.total > 0
      ? [
          {
            id: 'account',
            name: 'Seafile storage',
            used: Math.min(100, round((account.usage / account.total) * 100)),
            plan: `${round(account.total / GB)} GB`,
            link,
          },
        ]
      : [];
  return { stat: stats, folder: all, quota: limit };
}

export default definePlugin({
  id: 'seafile',
  name: 'Seafile',
  what: 'Files, libraries and storage',
  about:
    'Shows the number of files, libraries, users and connected devices, and the storage. Never shows names of files.',
  group: 'Files',
  popular: 26,
  logo: 'seafile',
  provides: { stat, folder, quota },
  finds: {
    images: ['seafileltd/seafile-mc', 'seafileltd/seafile-pro-mc', 'docker.seadrive.org/seafileltd/seafile-pro-mc'],
    charts: ['seafile'],
    port: 80,
    probe: { path: '/api2/server-info/', contains: '"seafile-basic"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'https://files.example.com' },
      token: { type: 'secret', label: 'Web API token' },
    },
    headers: { Authorization: 'Token {token}' },
    guide: {
      get: 'Get token',
      steps: [
        'Sign in as admin and open *Settings* in the menu of the account',
        'Select *Generate* under *Web API Auth Token*, then copy the token',
      ],
      access: 'Everything the account can do',
      wide: true,
      why: 'Seafile has one token for each account. Only an admin sees all libraries',
      open: { label: 'Open settings', path: '/profile/' },
      docs: 'https://seafile-api.readme.io/reference/introduction',
    },
    test: async (lab) => {
      const { version, features } = await lab.get<{ version?: string; features?: string[] }>('/api2/server-info/');
      if (!version || !features?.includes('seafile-basic')) throw new Error('There is no Seafile at this address');
      await lab.get('/api2/auth/ping/');
      return { version };
    },
  },
  collect: {
    libraries: {
      every: '15m',
      gives: ['stat', 'folder', 'quota'],
      run: async (lab) => {
        const system = await readSystem(lab);
        return system ? collectServer(lab, system) : collectAccount(lab);
      },
    },
  },
});
