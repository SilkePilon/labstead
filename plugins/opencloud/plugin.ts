import { type Draft, definePlugin, folder, HostError, quota, stat } from '@labstead/sdk';
import { type Any, pageAt, sumOf } from '../_media/api.ts';

interface Drive {
  id: string;
  name: string;
  driveType: string;
  webUrl?: string;
  quota?: { used?: number; total?: number };
}

const GB = 1e9;
const round = (value: number) => Math.round(value * 10) / 10;

const countUsers = (lab: Any) =>
  lab.get<{ value?: unknown[] }>('/graph/v1.0/users').then(
    ({ value }) => value?.length ?? 0,
    (error: unknown) => {
      if (error instanceof HostError && error.code === 'denied') return undefined;
      throw error;
    },
  );

async function collect(lab: Any) {
  const [{ value }, users] = await Promise.all([
    lab.get<{ value: Drive[] | null }>('/graph/v1.0/drives'),
    countUsers(lab),
  ]);
  const drives = (value ?? []).filter(({ driveType }) => driveType === 'personal' || driveType === 'project');
  const usedOf = ({ quota }: Drive) => quota?.used ?? 0;
  const used = sumOf(drives.map(usedOf));
  const spaces = drives.filter(({ driveType }) => driveType === 'project').length;
  const link = pageAt(lab, '/');
  const titleOf = ({ name, driveType }: Drive) => (driveType === 'personal' ? `Personal space of ${name}` : name);
  const stats: Draft<typeof stat>[] = [
    { id: 'storage', name: 'Storage used', value: round(used / GB), unit: 'GB', order: 1, link },
    { id: 'spaces', name: 'Spaces', value: spaces, unit: 'spaces', order: 2, link },
    ...(users === undefined ? [] : [{ id: 'users', name: 'Users', value: users, unit: 'users', order: 3, link }]),
  ];
  const all: Draft<typeof folder> = {
    id: 'spaces',
    name: 'OpenCloud spaces',
    type: 'files',
    size: used,
    largest: [...drives]
      .sort((a, b) => usedOf(b) - usedOf(a))
      .slice(0, 50)
      .map((drive) => ({ name: titleOf(drive), size: usedOf(drive) })),
    link,
  };
  const limits: Draft<typeof quota>[] = drives
    .filter(({ quota }) => (quota?.total ?? 0) > 0)
    .map((drive) => ({
      id: drive.id,
      name: `${drive.name} on OpenCloud`,
      used: Math.min(100, round((usedOf(drive) / drive.quota!.total!) * 100)),
      plan: `${round(drive.quota!.total! / GB)} GB`,
      link: drive.webUrl,
    }));
  return { stat: stats, folder: all, quota: limits };
}

export default definePlugin({
  id: 'opencloud',
  name: 'OpenCloud',
  what: 'Spaces, storage and limits',
  about: 'Shows the spaces with their storage and limits, and the number of users. Never shows names of files.',
  group: 'Files',
  popular: 30,
  logo: 'open-cloud-dark',
  provides: { stat, folder, quota },
  finds: {
    images: ['opencloudeu/opencloud-rolling', 'opencloudeu/opencloud', 'quay.io/opencloudeu/opencloud-rolling'],
    charts: ['opencloud'],
    port: 9200,
    https: true,
    probe: { path: '/status.php', contains: '"productname": "OpenCloud"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'https://cloud.example.com' },
      user: { type: 'text', label: 'User name' },
      token: { type: 'secret', label: 'App token' },
    },
    basic: { user: '{user}', password: '{token}' },
    guide: {
      get: 'Create app token',
      steps: [
        'Sign in as admin and open *Account*, then *Preferences*',
        'Create a token under *App Tokens* and copy it. It is only shown once',
      ],
      access: 'Everything the account can do',
      wide: true,
      why: 'OpenCloud has no smaller token. Only an admin sees all spaces',
      open: { label: 'Open account', path: '/account/preferences' },
      docs: 'https://docs.opencloud.eu/',
    },
    test: async (lab) => {
      const { productname, productversion } = await lab.get<Record<string, string>>('/status.php');
      if (productname !== 'OpenCloud') throw new Error('There is no OpenCloud at this address');
      await lab.get('/graph/v1.0/drives');
      return { version: productversion };
    },
  },
  collect: { spaces: { every: '15m', gives: ['stat', 'folder', 'quota'], run: collect } },
});
