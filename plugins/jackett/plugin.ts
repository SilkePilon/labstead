import { type Draft, definePlugin, HostError, stat } from '@labstead/sdk';
import { type Any, pageAt, type Row } from '../_arr/api.ts';
import { indexer as shared } from '../_arr/indexer.ts';

const { test } = shared.actions!;
const indexer = { ...shared, actions: { test } };
const access = { public: 'public', private: 'private', 'semi-private': 'semiPrivate' } as const;

async function readIndexers(lab: Any): Promise<Row[]> {
  const list = await lab.get<Row[] | string>('/api/v2.0/indexers', { query: { configured: true } });
  if (Array.isArray(list)) return list;
  if (typeof list === 'string' && list.includes('Jackett')) throw new HostError('login');
  throw new Error('There is no Jackett at this address');
}
async function signIn(lab: Any) {
  const page = await lab.fetch('/UI/Login');
  if (new URL(page.url).pathname.endsWith('/UI/Login'))
    await lab
      .fetch('/UI/Dashboard', { method: 'POST', form: { password: lab.secret('password') } })
      .catch(() => undefined);
  return { ttl: '12h' };
}

async function collectIndexers(lab: Any): Promise<{ indexer: Draft<typeof indexer>[]; stat: Draft<typeof stat>[] }> {
  const list = (await readIndexers(lab)).filter(({ configured }) => configured !== false);
  return {
    indexer: list.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      link: pageAt(lab, '/UI/Dashboard'),
      state: row.last_error ? 'failing' : 'working',
      type: 'torrent',
      access: access[row.type as keyof typeof access],
      problem: row.last_error ? String(row.last_error).split('\n', 1)[0]!.slice(0, 200) : undefined,
    })),
    stat: [{ id: 'indexers', name: 'Indexers', value: list.length, unit: 'indexers', order: 1 }],
  };
}

export default definePlugin({
  id: 'jackett',
  name: 'Jackett',
  what: 'Indexers and their errors',
  about: 'Shows which indexers are set up and which of them fail, and tests them.',
  group: 'Media',
  popular: 67,
  logo: 'jackett',
  provides: { indexer, stat },
  finds: {
    images: [
      'lscr.io/linuxserver/jackett',
      'linuxserver/jackett',
      'ghcr.io/linuxserver/jackett',
      'ghcr.io/home-operations/jackett',
      'ghcr.io/hotio/jackett',
      'ghcr.io/binhex/arch-jackett',
      'binhex/arch-jackett',
    ],
    charts: ['jackett'],
    port: 9117,
    probe: { path: '/UI/Login', contains: '<title>Jackett</title>' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:9117' },
      password: { type: 'secret', label: 'Admin password', optional: true, what: 'Empty when none is set' },
    },
    cookies: true,
    guide: {
      get: 'Find password',
      steps: [
        'Open Jackett and look at *Admin password* under *Jackett Configuration*',
        'Leave the password empty when none is set there',
      ],
      access: 'Everything in Jackett',
      why: 'The list of indexers needs the admin password. The API key only searches',
      wide: true,
      open: { label: 'Open Jackett', path: '/UI/Dashboard' },
      docs: 'https://github.com/Jackett/Jackett',
    },
    session: signIn,
    test: async (lab) => {
      await readIndexers(lab);
      const config = await lab.get<Row>('/api/v2.0/server/config');
      return { name: 'Jackett', version: String(config.app_version).replace(/^v/, '') };
    },
  },
  collect: {
    indexers: { every: '5m', gives: ['indexer', 'stat'], run: collectIndexers },
  },
  actions: {
    test: {
      on: 'indexer',
      run: async (lab, { item }) => {
        await lab.post(`/api/v2.0/indexers/${encodeURIComponent(item.id)}/test`, undefined, { timeout: '100s' });
        lab.refresh();
      },
    },
  },
  alerts: {
    failing: {
      on: 'indexer',
      field: 'state',
      is: ['failing'],
      for: '30m',
      title: 'Indexer {name}',
      why: '{problem}',
      tone: 'look',
      fix: 'test',
    },
  },
});
