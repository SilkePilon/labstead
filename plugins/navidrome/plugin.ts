import { count, definePlugin, event, folder, job, stat, stream, unused } from '@labstead/sdk';
import { type Any, HOUR, pageAt, type Row, timeOf } from '../_media/api.ts';
import { inSteps } from '../_media/scan.ts';
import { fillShelves, type Shelf, type Title } from '../_media/shelf.ts';
import { plainQuery, testOf } from '../_subsonic/api.ts';
import { collectAdded, collectPlaying, collectScan, countUsers, type Pages, runScan } from '../_subsonic/collect.ts';

const PAGE = 500;

const pagesOf = (lab: Any): Pages => ({
  home: pageAt(lab, '/app/'),
  album: (id) => pageAt(lab, `/app/#/album/${encodeURIComponent(id)}/show`),
});

const library = inSteps(12 * HOUR, async function* (first) {
  let lab = first;
  const libraries = await lab.get<Row[]>('/api/library', { query: { _start: 0, _end: 100 } });
  const isAlone = (await countUsers(lab)) === 1;
  const shelves = new Map<number, Shelf>(
    libraries.map(({ id, name, path }) => [
      id,
      {
        id: String(id),
        name: libraries.length > 1 ? name : 'Music',
        type: 'music',
        path,
        titles: [],
        link: pagesOf(lab).home,
      },
    ]),
  );
  for (let start = 0; ; start += PAGE) {
    const albums = await lab.get<Row[]>('/api/album', {
      query: { _start: start, _end: start + PAGE, _sort: 'recently_added', _order: 'ASC' },
    });
    for (const album of albums) {
      const title: Title = {
        name: [album.name, album.albumArtist].filter(Boolean).join(', '),
        size: Number(album.size) || 0,
        addedAt: timeOf(album.createdAt),
        playedAt: isAlone ? timeOf(album.playDate) : undefined,
      };
      shelves.get(album.libraryId ?? libraries[0]?.id)?.titles.push(title);
    }
    if (albums.length < PAGE) break;
    lab = yield;
  }
  return fillShelves(lab, 'navidrome', [...shelves.values()]);
});

async function collectCounts(lab: Any) {
  const [libraries, users] = await Promise.all([
    lab.get<Row[]>('/api/library', { query: { _start: 0, _end: 100 } }),
    countUsers(lab),
  ]);
  const total = (key: string) => libraries.reduce((sum, one) => sum + (Number(one[key]) || 0), 0);
  const link = pagesOf(lab).home;
  return [
    { id: 'songs', name: 'Songs', value: total('totalSongs'), unit: 'songs', order: 1, link },
    { id: 'albums', name: 'Albums', value: total('totalAlbums'), unit: 'albums', order: 2, link },
    { id: 'artists', name: 'Artists', value: total('totalArtists'), unit: 'artists', order: 3, link },
    ...(users ? [{ id: 'users', name: 'Users', value: users, unit: 'users', order: 4, link }] : []),
  ];
}

export default definePlugin({
  id: 'navidrome',
  name: 'Navidrome',
  what: 'Music that plays, albums and scans',
  about: 'Shows who is listening to what, the size of the music library and new albums, and scans for new music.',
  group: 'Media',
  popular: 64,
  logo: 'navidrome',
  provides: { stream, stat, job, folder, unused, event },
  finds: {
    images: ['deluan/navidrome', 'ghcr.io/navidrome/navidrome', 'navidrome/navidrome'],
    charts: ['navidrome'],
    port: 4533,
    probe: { path: '/app/', contains: 'content="Navidrome"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:4533' },
      user: { type: 'text', label: 'User name' },
      password: { type: 'secret', label: 'Password' },
    },
    query: plainQuery,
    guide: {
      get: 'About the account',
      steps: [
        'Open *Users* in the menu at the top and select *Create*',
        'Enter a name and password',
        'Turn on *Is Admin* to scan the library from here and to count users',
      ],
      access: 'Listening, and scans with an admin account',
      open: { label: 'Open users', path: '/app/#/user' },
      docs: 'https://www.navidrome.org/docs/usage/security/',
    },
    session: async (lab) => {
      const { token, subsonicToken, subsonicSalt } = await lab.post<Row>('/auth/login', {
        username: lab.config.user,
        password: lab.secret('password'),
      });
      return {
        headers: { 'X-ND-Authorization': `Bearer ${token}` },
        query: { u: lab.config.user, t: subsonicToken, s: subsonicSalt },
        ttl: '12h',
      };
    },
    test: async (lab) => {
      const { type, version, isAdmin } = await testOf(lab, 'Navidrome');
      if (type !== 'navidrome') throw new Error('There is no Navidrome at this address');
      await lab.get('/api/library', { query: { _start: 0, _end: 1 } });
      return { version, cannot: isAdmin ? [] : ['run', 'scan'] };
    },
  },
  settings: {
    unplayed: count({ default: 12, min: 1, max: 120, unit: 'months', label: 'Unplayed after' }),
  },
  collect: {
    playing: {
      every: '5s',
      gives: ['stream'],
      run: async (lab) => ({ stream: await collectPlaying(lab, pagesOf(lab)) }),
    },
    jobs: { every: '1m', gives: ['job'], run: async (lab) => ({ job: await collectScan(lab, pagesOf(lab)) }) },
    counts: { every: '15m', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab) }) },
    added: { every: '15m', gives: ['event'], run: async (lab) => ({ event: await collectAdded(lab, pagesOf(lab)) }) },
    library: { every: '10m', gives: ['folder', 'unused'], run: (lab) => library.read(lab) },
  },
  actions: {
    run: {
      on: 'job',
      timeout: '6h',
      run: async (lab) => {
        await runScan(lab);
        library.again();
        for (const collector of ['jobs', 'library', 'counts', 'added']) lab.refresh(collector);
      },
    },
    scan: {
      on: 'folder',
      timeout: '6h',
      run: async (lab) => {
        await runScan(lab);
        library.again();
        for (const collector of ['jobs', 'library', 'counts', 'added']) lab.refresh(collector);
      },
    },
  },
});
