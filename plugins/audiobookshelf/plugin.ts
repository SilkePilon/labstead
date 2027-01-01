import {
  count,
  type Draft,
  definePlugin,
  event,
  folder,
  HostError,
  issue,
  job,
  stat,
  stream,
  unused,
} from '@labstead/sdk';
import { type Any, HOUR, listOf, MINUTE, MONTH, many, pageAt, type Row } from '../_media/api.ts';
import { issuesOf } from '../_media/broken.ts';
import { inSteps } from '../_media/scan.ts';
import { fillShelves, type Shelf } from '../_media/shelf.ts';
import { audioText, screenOf } from '../_media/words.ts';

const PAGE = 500;
const STILL_PLAYING = 2 * MINUTE;
const SESSIONS = 200;
const MOST_SESSIONS = 10_000;
const TRANSCODE = 2;
const LOCAL = 3;

const librariesOf = async (lab: Any) => listOf<Row>((await lab.get<Row>('/api/libraries')).libraries);
const usersOf = async (lab: Any) => listOf<Row>((await lab.get<Row>('/api/users')).users);
const libraryPage = (lab: Any, id: string) => pageAt(lab, `/library/${id}`);
const itemPage = (lab: Any, id: string) => pageAt(lab, `/item/${id}`);

let names = new Map<string, string>();
async function nameOf(lab: Any, id: string): Promise<string | undefined> {
  if (!names.has(id)) names = new Map((await usersOf(lab)).map((user) => [user.id, user.username]));
  return names.get(id);
}

async function collectStreams(lab: Any): Promise<Draft<typeof stream>[]> {
  const { openSessions } = await lab.get<Row>('/api/users/online');
  const playing = listOf<Row>(openSessions).filter(({ updatedAt }) => Date.now() - updatedAt < STILL_PLAYING);
  const list: Draft<typeof stream>[] = [];
  for (const session of playing) {
    const { deviceInfo: device = {}, audioTracks, playMethod } = session;
    const podcast = session.mediaType === 'podcast';
    const track = listOf<Row>(audioTracks)[0];
    list.push({
      id: session.id,
      name: session.displayTitle,
      note: session.displayAuthor || undefined,
      link: itemPage(lab, session.libraryItemId),
      type: podcast ? 'other' : 'audiobook',
      user: await nameOf(lab, session.userId),
      device: device.deviceName || device.clientName || device.browserName || undefined,
      screen: screenOf(device.clientName, device.browserName, device.osName, device.deviceName),
      paused: false,
      position: session.currentTime * 1000,
      length: session.duration > 0 ? session.duration * 1000 : undefined,
      method: playMethod === TRANSCODE ? 'transcoding' : 'direct',
      quality: playMethod === LOCAL ? 'Downloaded' : undefined,
      audio: audioText(track?.codec, track?.channels),
    });
  }
  return list;
}

async function collectJobs(lab: Any): Promise<Draft<typeof job>[]> {
  const [libraries, { tasks }] = await Promise.all([librariesOf(lab), lab.get<Row>('/api/tasks')]);
  const scans = listOf<Row>(tasks).filter(({ action }) => action === 'library-scan');
  return libraries.map(({ id, name, lastScan, settings }) => {
    const scan = scans.find(({ data }) => data?.libraryId === id);
    const isRunning = Boolean(scan && !scan.isFinished);
    const failed = Boolean(scan?.isFailed);
    return {
      id,
      name: `Scan ${name}`,
      link: pageAt(lab, '/config/libraries'),
      state: isRunning ? 'running' : failed ? 'failed' : lastScan ? 'succeeded' : 'scheduled',
      enabled: Boolean(settings?.autoScanCronExpression) || settings?.disableWatcher !== true,
      schedule: settings?.autoScanCronExpression || undefined,
      lastAt: lastScan || undefined,
      problem: failed ? scan!.error || 'The scan failed' : undefined,
      cannot: isRunning ? ['run'] : [],
    };
  });
}

async function scanLibrary(lab: Any, id: string): Promise<void> {
  await lab.post(`/api/libraries/${encodeURIComponent(id)}/scan`);
  lab.refresh('jobs');
  for (let round = 0; ; round++) {
    await lab.sleep(round < 10 ? '1s' : '5s');
    const { tasks } = await lab.get<Row>('/api/tasks');
    const scan = listOf<Row>(tasks).find(({ action, data }) => action === 'library-scan' && data?.libraryId === id);
    if (scan?.isFailed) throw new Error(scan.error || 'The scan failed');
    if (!scan || scan.isFinished) return;
  }
}

async function collectCounts(lab: Any): Promise<Draft<typeof stat>[]> {
  const [libraries, users] = await Promise.all([librariesOf(lab), usersOf(lab)]);
  const totals = { books: 0, podcasts: 0, authors: 0 };
  for (const { id, mediaType } of libraries) {
    const { totalItems, totalAuthors } = await lab.get<Row>(`/api/libraries/${encodeURIComponent(id)}/stats`);
    totals[mediaType === 'podcast' ? 'podcasts' : 'books'] += Number(totalItems) || 0;
    totals.authors += Number(totalAuthors) || 0;
  }
  const rows: [id: string, name: string, value: number][] = [
    ['books', 'Books', totals.books],
    ['podcasts', 'Podcasts', totals.podcasts],
    ['authors', 'Authors', totals.authors],
    ['users', 'Users', users.length],
  ];
  return rows
    .filter(([id, , value]) => value > 0 || id === 'books')
    .map(([id, name, value], order) => ({ id, name, value, unit: id, order: order + 1, link: pageAt(lab, '/') }));
}

async function collectListened(lab: Any): Promise<Draft<typeof stat>[]> {
  const from = Date.now() - MONTH;
  let seconds = 0;
  for (let page = 0; page * SESSIONS < MOST_SESSIONS; page++) {
    const { sessions } = await lab.get<Row>('/api/sessions', {
      query: { itemsPerPage: SESSIONS, page, sort: 'updatedAt', desc: 1 },
    });
    const recent = listOf<Row>(sessions).filter(({ updatedAt }) => updatedAt >= from);
    for (const { timeListening } of recent) seconds += Number(timeListening) || 0;
    if (recent.length < SESSIONS) break;
  }
  return [
    {
      ...{ id: 'listened', name: 'Listened in 30 days', unit: 'hours', order: 5 },
      value: Math.round((seconds * 1000 * 10) / HOUR) / 10,
      link: pageAt(lab, '/config/sessions'),
    },
  ];
}

async function collectBroken(lab: Any): Promise<Draft<typeof issue>[]> {
  const found = [];
  for (const { id, name, mediaType } of await librariesOf(lab)) {
    const { results, total } = await lab.get<Row>(`/api/libraries/${encodeURIComponent(id)}/items`, {
      query: { limit: 3, page: 0, minified: 1, filter: 'issues' },
    });
    const count = Number(total) || 0;
    found.push({
      id,
      name: `${many(count, mediaType === 'podcast' ? 'missing podcast' : 'missing book')} in ${name}`,
      count,
      titles: listOf<Row>(results).map(titleOf),
      reason: 'Files not found or not readable',
      link: pageAt(lab, `/library/${id}/bookshelf?filter=issues`),
    });
  }
  return issuesOf(lab, found);
}

const titleOf = ({ media }: Row) => String(media?.metadata?.title ?? 'Unknown');

async function collectAdded(lab: Any): Promise<Draft<typeof event>[]> {
  const found: Row[] = [];
  for (const { id } of await librariesOf(lab)) {
    const { results } = await lab.get<Row>(`/api/libraries/${encodeURIComponent(id)}/items`, {
      query: { limit: 10, page: 0, minified: 1, sort: 'addedAt', desc: 1 },
    });
    found.push(...listOf<Row>(results));
  }
  return found
    .filter(({ addedAt }) => addedAt > 0)
    .sort((a, b) => b.addedAt - a.addedAt)
    .slice(0, 20)
    .map((item) => ({
      id: `added-${item.id}`,
      name: [titleOf(item), item.media?.metadata?.authorName].filter(Boolean).join(', '),
      link: itemPage(lab, item.id),
      ...{ at: item.addedAt, type: 'other', reason: 'Added to the library', level: 'info' },
    }));
}

const library = inSteps(12 * HOUR, async function* (first) {
  let lab = first;
  const played = new Map<string, number>();
  for (const { id } of await usersOf(lab)) {
    const { mediaProgress } = await lab.get<Row>(`/api/users/${encodeURIComponent(id)}`);
    for (const { libraryItemId, lastUpdate } of listOf<Row>(mediaProgress))
      played.set(libraryItemId, Math.max(played.get(libraryItemId) ?? 0, Number(lastUpdate) || 0));
    lab = yield;
  }
  const shelves: Shelf[] = [];
  for (const { id, name, folders } of await librariesOf(lab)) {
    const shelf: Shelf = {
      ...{ id, name, type: 'books', titles: [], link: libraryPage(lab, id) },
      path: listOf<Row>(folders)[0]?.fullPath,
    };
    shelves.push(shelf);
    for (let page = 0; ; page++) {
      const { results } = await lab.get<Row>(`/api/libraries/${encodeURIComponent(id)}/items`, {
        query: { limit: PAGE, page, minified: 1, sort: 'addedAt' },
      });
      const items = listOf<Row>(results);
      for (const item of items) {
        shelf.titles.push({
          name: titleOf(item),
          size: Number(item.size ?? item.media?.size) || 0,
          addedAt: item.addedAt,
          playedAt: played.get(item.id) || undefined,
        });
      }
      lab = yield;
      if (items.length < PAGE) break;
    }
  }
  return fillShelves(lab, 'audiobookshelf', shelves);
});

async function scanAndRead(lab: Any, id: string): Promise<void> {
  await scanLibrary(lab, id);
  library.again();
  for (const collector of ['jobs', 'library', 'counts', 'broken', 'added']) lab.refresh(collector);
}

export default definePlugin({
  id: 'audiobookshelf',
  name: 'Audiobookshelf',
  what: 'Who listens, books, podcasts and scans',
  about: 'Shows who listens to which book or podcast, hours listened and missing books, and scans libraries.',
  group: 'Media',
  logo: 'audiobookshelf',
  provides: { stream, stat, job, issue, folder, unused, event },
  finds: {
    images: ['ghcr.io/advplyr/audiobookshelf', 'advplyr/audiobookshelf'],
    charts: ['audiobookshelf'],
    ports: [80, 13_378],
    probe: { path: '/status', contains: '"app":"audiobookshelf"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:13378' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { Authorization: 'Bearer {key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Open *Settings*, then *API Keys*, and select *Add API Key*',
        'Choose an admin at *Act on behalf of user* and create the key',
        'Copy the key. It is only shown once',
      ],
      access: 'Everything the admin may do',
      why: 'Only an admin can see who is listening',
      wide: true,
      open: { label: 'Open API keys', path: '/config/api-keys' },
      docs: 'https://www.audiobookshelf.org/guides/api-keys/',
    },
    test: async (lab) => {
      const status = await lab.get<Row>('/status').catch((error: unknown) => {
        if (error instanceof HostError && error.code === 'missing') return undefined;
        throw error;
      });
      if (status?.app !== 'audiobookshelf') throw new Error('There is no Audiobookshelf at this address');
      await lab.get('/api/users/online').catch((error: unknown) => {
        if (error instanceof HostError && ['denied', 'missing'].includes(error.code))
          throw new Error('This key belongs to a user without admin rights. Create one for an admin');
        throw error;
      });
      return { version: status.serverVersion };
    },
  },
  settings: {
    unplayed: count({ default: 12, min: 1, max: 120, unit: 'months', label: 'Unplayed after' }),
  },
  collect: {
    streams: { every: '5s', gives: ['stream'], run: async (lab) => ({ stream: await collectStreams(lab) }) },
    jobs: { every: '1m', gives: ['job'], run: async (lab) => ({ job: await collectJobs(lab) }) },
    counts: { every: '15m', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab) }) },
    listened: { every: '1h', gives: ['stat'], run: async (lab) => ({ stat: await collectListened(lab) }) },
    broken: { every: '15m', gives: ['issue'], run: async (lab) => ({ issue: await collectBroken(lab) }) },
    added: { every: '15m', gives: ['event'], run: async (lab) => ({ event: await collectAdded(lab) }) },
    library: { every: '10m', gives: ['folder', 'unused'], run: (lab) => library.read(lab) },
  },
  actions: {
    run: {
      on: 'job',
      timeout: '6h',
      run: (lab, { item }) => scanAndRead(lab, item.id),
    },
    scan: {
      on: 'folder',
      timeout: '6h',
      run: (lab, { item }) => scanAndRead(lab, item.id),
    },
  },
});
