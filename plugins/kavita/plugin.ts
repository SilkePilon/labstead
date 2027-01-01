import { type Draft, definePlugin, event, folder, HostError, issue, job, stat, stream } from '@labstead/sdk';
import { type Any, HOUR, listOf, MINUTE, many, pageAt, type Row } from '../_media/api.ts';
import { issuesOf } from '../_media/broken.ts';
import { screenOf } from '../_media/words.ts';

const STILL_READING = 10 * MINUTE;
const BY_LAST_ADDED = 4;
const WEB = 1;
const apps: Record<number, string> = { 2: 'Web app', 3: 'KOReader', 4: 'Panels', 5: 'Librera', 6: 'OPDS', 7: 'Kobo' };
const systems: Record<number, string> = { 1: 'Windows', 2: 'macOS', 3: 'iOS', 4: 'Linux', 5: 'Android' };
const outcomes: Record<number, string> = {
  2: 'Folder is empty',
  3: 'Folder cannot be read',
  4: 'Folder not found',
  5: 'The scan failed',
};
const reasons: Record<number, string> = {
  0: 'Files cannot be read',
  1: 'File names not recognized',
  2: 'Files without a series name',
  3: 'Files cannot be unpacked',
  5: 'Broken EPUB files',
  6: 'Files without pages',
  9: 'Files cannot be opened',
};

const utcOf = (text: unknown) => {
  const value = String(text ?? '');
  const time = Date.parse(/(Z|[+-]\d\d:\d\d)$/.test(value) ? value : `${value}Z`);
  return time > 1e11 ? time : undefined;
};
const orNothing =
  <T>(nothing: T) =>
  (error: unknown): T => {
    if (error instanceof HostError && error.code === 'missing') return nothing;
    throw error;
  };
const librariesOf = (lab: Any) => lab.get<Row[]>('/api/Library/libraries');
const libraryPage = (lab: Any, id: number | string) => pageAt(lab, `/library/${id}`);
const activityOf = (lab: Any) => lab.get<Row>('/api/Server/activity').catch(orNothing<Row>({}));

let clock: { offset: number; until: number } | undefined;
async function offsetOf(lab: Any): Promise<number> {
  if (clock && clock.until > Date.now()) return clock.offset;
  const users = await lab.get<Row[]>('/api/Users');
  const user = users.find(({ lastActive, lastActiveUtc }) => utcOf(lastActive) && utcOf(lastActiveUtc));
  const offset = user ? Math.round((utcOf(user.lastActive)! - utcOf(user.lastActiveUtc)!) / MINUTE) * MINUTE : 0;
  clock = { offset, until: Date.now() + HOUR };
  return offset;
}

async function collectStreams(lab: Any): Promise<Draft<typeof stream>[]> {
  const sessions = await lab.get<Row[]>('/api/Activity/current').catch(orNothing<Row[]>([]));
  return sessions.flatMap(({ id, username, isActive, activityData }) => {
    const last = listOf<Row>(activityData).at(-1);
    const at = utcOf(last?.endTimeUtc ?? last?.startTimeUtc);
    if (!isActive || !last || !at || Date.now() - at > STILL_READING) return [];
    const client = last.clientInfo ?? {};
    const device = client.clientType === WEB ? client.browser : apps[client.clientType];
    const system = systems[client.platform];
    const page = last.totalPages > 0 ? `Page ${Math.min(last.endPage + 1, last.totalPages)} of ${last.totalPages}` : '';
    return [
      {
        id: String(id),
        name: last.seriesName,
        note: [last.chapterTitle, page].filter(Boolean).join(', ') || undefined,
        link: pageAt(lab, `/library/${last.libraryId}/series/${last.seriesId}`),
        type: 'book' as const,
        user: username || undefined,
        device: device || system || undefined,
        screen: client.clientType === 7 ? ('tablet' as const) : screenOf(client.deviceType, system, device),
      },
    ];
  });
}

const scanOf = (activity: Row, id: number) => {
  const running = listOf<Row>(activity.running).find(({ body }) => body?.libraryId === id);
  for (const { startedUtc, endedUtc, scanSummaries } of listOf<Row>(activity.recentJobs)) {
    const summary = listOf<Row>(scanSummaries).find(({ libraryId }) => libraryId === id);
    if (summary) return { running, startedAt: utcOf(startedUtc), endedAt: utcOf(endedUtc), summary };
  }
  return { running };
};
async function collectJobs(lab: Any): Promise<Draft<typeof job>[]> {
  const [libraries, activity, offset] = await Promise.all([librariesOf(lab), activityOf(lab), offsetOf(lab)]);
  const plan = listOf<Row>(activity.upcoming).find(({ taskId }) => taskId === 'scan-libraries');
  return libraries.map(({ id, name, lastScanned }) => {
    const { running, startedAt, endedAt, summary } = scanOf(activity, id);
    const scanned = utcOf(lastScanned);
    const lastAt = startedAt ?? (scanned && scanned - offset);
    const problem = outcomes[summary?.outcome];
    return {
      id: String(id),
      name: `Scan ${name}`,
      link: libraryPage(lab, id),
      state: running ? 'running' : problem ? 'failed' : lastAt ? 'succeeded' : 'scheduled',
      enabled: activity.upcoming === undefined || plan !== undefined,
      schedule: plan?.cron || undefined,
      nextAt: utcOf(plan?.nextRunUtc),
      lastAt,
      took: startedAt && endedAt ? endedAt - startedAt : undefined,
      problem: running ? undefined : problem,
      cannot: running ? ['run'] : [],
    };
  });
}

const scannedAt = async (lab: Any, id: string) =>
  (await librariesOf(lab)).find((library) => String(library.id) === id)?.lastScanned;
async function scanLibrary(lab: Any, id: string): Promise<void> {
  const before = await scannedAt(lab, id);
  await lab.post('/api/Library/scan', undefined, { query: { libraryId: id } });
  lab.refresh('jobs');
  for (let round = 0; ; round++) {
    await lab.sleep(round < 10 ? '1s' : '5s');
    const { running, summary, endedAt } = scanOf(await activityOf(lab), Number(id));
    if (running) {
      lab.step(running.title, Math.round(Number(running.body?.progress) * 100) || undefined);
      continue;
    }
    if ((await scannedAt(lab, id)) !== before) return;
    const problem = outcomes[summary?.outcome];
    if (problem && endedAt && Date.now() - endedAt < MINUTE) throw new Error(problem);
  }
}

async function collectCounts(lab: Any) {
  const [counts, users, libraries] = await Promise.all([
    lab.get<Row>('/api/Stats/server/stats'),
    lab.get<Row[]>('/api/Users'),
    librariesOf(lab),
  ]);
  const rows: [id: string, name: string, value: number, path: string][] = [
    ['series', 'Series', counts.seriesCount, '/all-series'],
    ['files', 'Files', counts.totalFiles, '/settings#admin-statistics'],
    ['users', 'Users', users.length, '/settings#admin-users'],
    ['hours', 'Reading time', Math.round(Number(counts.totalReadingTime) || 0), '/settings#admin-statistics'],
  ];
  const stats = rows.map(
    ([id, name, value, path], order): Draft<typeof stat> => ({
      ...{ id, name, value: Number(value) || 0, unit: id, order: order + 1, link: pageAt(lab, path) },
    }),
  );
  const [only] = libraries.length === 1 ? libraries : [];
  const shelf: Draft<typeof folder> = {
    id: 'library',
    name: only?.name ?? 'All libraries',
    type: 'books',
    path: listOf<string>(only?.folders)[0],
    link: only ? libraryPage(lab, only.id) : pageAt(lab, '/settings#admin-libraries'),
    size: Number(counts.totalSize) || 0,
    items: Number(counts.seriesCount) || 0,
    scannedAt: Date.now(),
    largest: [],
  };
  return { stat: stats, folder: libraries.length ? [shelf] : [] };
}

const fileOf = (path: unknown) => String(path).split(/[\\/]/).at(-1)!;
async function collectBroken(lab: Any): Promise<Draft<typeof issue>[]> {
  const errors = (await lab.get<Row[]>('/api/Server/media-errors')).filter(
    ({ isDismissed, reason = 0 }) => !isDismissed && reasons[reason],
  );
  const groups = Map.groupBy(errors, ({ reason = 0 }) => Number(reason));
  return issuesOf(
    lab,
    [...groups].map(([reason, files]) => ({
      id: `files-${reason}`,
      name: many(files.length, 'failed file'),
      count: files.length,
      titles: files.slice(0, 3).map(({ filePath }) => fileOf(filePath)),
      reason: reasons[reason]!,
      link: pageAt(lab, '/settings#admin-media-issues'),
    })),
  );
}

async function collectAdded(lab: Any): Promise<Draft<typeof event>[]> {
  const list = await lab.post<Row[]>(
    '/api/Series/all-v2',
    {
      ...{ id: 0, name: '', statements: [], combination: 1, limitTo: 0, entityType: 0 },
      sortOptions: { sortField: BY_LAST_ADDED, isAscending: false },
    },
    { query: { PageNumber: 1, PageSize: 20 } },
  );
  return list.flatMap(({ id, name, libraryId, lastChapterAddedUtc }) => {
    const at = utcOf(lastChapterAddedUtc);
    if (!at) return [];
    const link = pageAt(lab, `/library/${libraryId}/series/${id}`);
    return [
      { id: `added-${id}-${at}`, name, link, at, type: 'other', reason: 'Added to the library', level: 'info' },
    ] satisfies Draft<typeof event>[];
  });
}

const refreshAll = (lab: Any) => {
  for (const collector of ['jobs', 'counts', 'broken', 'added']) lab.refresh(collector);
};

export default definePlugin({
  id: 'kavita',
  name: 'Kavita',
  what: 'Who reads, comics, books and scans',
  about:
    'Shows who reads which comic or book, new series, files that failed and the size of the library, and scans it.',
  group: 'Media',
  logo: 'kavita',
  provides: { stream, stat, job, issue, folder, event },
  finds: {
    images: [
      ...['ghcr.io/kareadita/kavita', 'jvmilazz0/kavita', 'kizaing/kavita'],
      ...['lscr.io/linuxserver/kavita', 'linuxserver/kavita'],
    ],
    charts: ['kavita'],
    port: 5000,
    probe: { path: '/', contains: '<title>Kavita</title>' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:5000' },
      key: { type: 'secret', label: 'Auth key' },
    },
    headers: { 'x-api-key': '{key}' },
    guide: {
      get: 'Create auth key',
      steps: [
        'Sign in as an admin and open *Settings*, then *Auth Keys / OPDS*',
        'Select *New*, enter a name, choose *Never* at *Expiration* and save',
        'Copy the key from the list',
      ],
      access: 'Everything the admin may do',
      why: 'Only an admin can see who is reading and which files failed',
      wide: true,
      open: { label: 'Open auth keys', path: '/settings#clients' },
      docs: 'https://www.kavitareader.com/docs/api/',
    },
    test: async (lab) => {
      const health = await lab.get('/api/Health').catch(orNothing(undefined));
      if (health !== 'Ok') throw new Error('There is no Kavita at this address');
      const info = await lab.get<Row>('/api/Server/server-info-slim').catch((error: unknown) => {
        if (error instanceof HostError && error.code === 'denied')
          throw new Error('This key belongs to a user without admin rights. Create one as an admin');
        throw error;
      });
      return { version: String(info.kavitaVersion).replace(/^(\d+\.\d+\.\d+)\.0$/, '$1'), same: info.installId };
    },
  },
  collect: {
    streams: { every: '10s', gives: ['stream'], run: async (lab) => ({ stream: await collectStreams(lab) }) },
    jobs: { every: '1m', gives: ['job'], run: async (lab) => ({ job: await collectJobs(lab) }) },
    counts: { every: '15m', gives: ['stat', 'folder'], run: (lab) => collectCounts(lab) },
    broken: { every: '15m', gives: ['issue'], run: async (lab) => ({ issue: await collectBroken(lab) }) },
    added: { every: '15m', gives: ['event'], run: async (lab) => ({ event: await collectAdded(lab) }) },
  },
  actions: {
    run: {
      on: 'job',
      timeout: '6h',
      run: async (lab, { item }) => {
        await scanLibrary(lab, item.id);
        refreshAll(lab);
      },
    },
    scan: {
      on: 'folder',
      timeout: '6h',
      run: async (lab) => {
        for (const { id } of await librariesOf(lab)) await scanLibrary(lab, String(id));
        refreshAll(lab);
      },
    },
  },
});
