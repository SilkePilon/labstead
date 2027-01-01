import { definePlugin, event, job, stat, stream } from '@labstead/sdk';
import { type Any, listOf, pageAt, type Row } from '../_media/api.ts';
import { plainQuery, rest, testOf } from '../_subsonic/api.ts';
import { collectAdded, collectPlaying, collectScan, countUsers, type Pages, runScan } from '../_subsonic/collect.ts';

const pagesOf = (lab: Any): Pages => ({ home: pageAt(lab, '/'), album: () => pageAt(lab, '/') });

const names: Record<string, string> = {
  'airsonic-advanced': 'Airsonic',
  gonic: 'Gonic',
  lms: 'LMS',
  ampache: 'Ampache',
  funkwhale: 'Funkwhale',
  supysonic: 'Supysonic',
  navidrome: 'Navidrome',
};

async function collectCounts(lab: Any) {
  const [{ artists }, { scanStatus, openSubsonic }, users] = await Promise.all([
    rest(lab, 'getArtists.view'),
    rest(lab, 'getScanStatus.view'),
    countUsers(lab),
  ]);
  const all = listOf<Row>(artists?.index).flatMap(({ artist }) => listOf<Row>(artist));
  const albums = all.reduce((sum, { albumCount }) => sum + (Number(albumCount) || 0), 0);
  const link = pagesOf(lab).home;
  const rows: [id: string, value: number][] = [
    ['songs', openSubsonic ? Number(scanStatus?.count) || 0 : 0],
    ['albums', albums],
    ['artists', all.length],
    ['users', users],
  ];
  return rows
    .filter(([, value]) => value > 0)
    .map(([id, value], order) => ({
      ...{ id, value, unit: id, order: order + 1, link },
      name: id.charAt(0).toUpperCase() + id.slice(1),
    }));
}

export default definePlugin({
  id: 'subsonic',
  name: 'Subsonic',
  what: 'Music that plays, albums and scans',
  about:
    'Works with music servers that speak the Subsonic API: Airsonic, Gonic, LMS, Ampache, Funkwhale and others. Shows who listens to what and scans for new music.',
  group: 'Media',
  logo: 'airsonic',
  provides: { stream, stat, job, event },
  finds: [
    {
      images: ['sentriz/gonic', 'ghcr.io/sentriz/gonic'],
      charts: ['gonic'],
      port: 80,
      probe: { path: '/rest/ping.view?f=json', contains: '"type":"gonic"' },
    },
    {
      images: [
        'airsonicadvanced/airsonic-advanced',
        'lscr.io/linuxserver/airsonic-advanced',
        'linuxserver/airsonic-advanced',
        'ghcr.io/linuxserver/airsonic-advanced',
        'ghcr.io/kagemomiji/airsonic-advanced',
        'airsonic/airsonic',
      ],
      charts: ['airsonic', 'airsonic-advanced'],
      port: 4040,
    },
    { images: ['epoupon/lms'], port: 5082 },
  ],
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:4040' },
      user: { type: 'text', label: 'User name' },
      password: { type: 'secret', label: 'Password' },
    },
    query: plainQuery,
    guide: {
      get: 'About the account',
      steps: [
        'Open the users in the settings of the music server',
        'Create a user, with the admin role to scan the library from here',
        'Enter its name and password',
      ],
      access: 'Listening, and scans with an admin account',
      docs: 'https://opensubsonic.netlify.app/docs/api-reference/',
    },
    session: async (lab) => {
      const s = crypto.randomUUID().replaceAll('-', '');
      const t = await lab.hash('md5', `${lab.secret('password')}${s}`);
      return { query: { u: lab.config.user, t, s }, ttl: '12h' };
    },
    test: async (lab) => {
      const { type, version, isAdmin } = await testOf(lab, 'music server with the Subsonic API');
      return { name: names[String(type).toLowerCase()] ?? 'Subsonic', version, cannot: isAdmin ? [] : ['run'] };
    },
  },
  collect: {
    playing: {
      every: '5s',
      gives: ['stream'],
      run: async (lab) => ({ stream: await collectPlaying(lab, pagesOf(lab)) }),
    },
    jobs: { every: '1m', gives: ['job'], run: async (lab) => ({ job: await collectScan(lab, pagesOf(lab)) }) },
    counts: { every: '1h', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab) }) },
    added: { every: '15m', gives: ['event'], run: async (lab) => ({ event: await collectAdded(lab, pagesOf(lab)) }) },
  },
  actions: {
    run: {
      on: 'job',
      timeout: '6h',
      run: async (lab) => {
        await runScan(lab);
        for (const collector of ['jobs', 'counts', 'added']) lab.refresh(collector);
      },
    },
  },
});
