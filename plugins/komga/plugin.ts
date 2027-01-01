import { type Draft, definePlugin, event, folder, HostError, issue, job, stat } from '@labstead/sdk';
import { type Any, DAY, HOUR, listOf, many, pageAt, type Row, timeOf } from '../_media/api.ts';
import { type Broken, issuesOf } from '../_media/broken.ts';

const SCAN = 'ScanLibrary';
const QUEUE = 'tasks';
const SHOWN = 100;
const intervals: Record<string, number> = {
  HOURLY: HOUR,
  EVERY_6H: 6 * HOUR,
  EVERY_12H: 12 * HOUR,
  DAILY: DAY,
  WEEKLY: 7 * DAY,
};

let queue: Record<string, number> = {};
const scanning = new Set<string>();

const waitingIn = (tasks: Record<string, number>) => Object.values(tasks).reduce((sum, count) => sum + count, 0);
const librariesOf = (lab: Any) => lab.get<Row[]>('/api/v1/libraries');
const libraryPage = (lab: Any, id: string) => pageAt(lab, `/libraries/${id}/series`);

async function metric(lab: Any, name: string, tag?: string, statistic?: string): Promise<number> {
  const found = await lab
    .get<Row>(`/actuator/metrics/${name}`, { query: tag ? { tag } : {} })
    .catch((error: unknown) => {
      if (error instanceof HostError && error.code === 'missing') return undefined;
      throw error;
    });
  const rows = listOf<Row>(found?.measurements);
  return Number((rows.find((row) => row.statistic === statistic) ?? rows[0])?.value) || 0;
}

async function collectJobs(lab: Any): Promise<Draft<typeof job>[]> {
  const libraries = await librariesOf(lab);
  const scans = (queue[SCAN] ?? 0) > 0;
  const waiting = waitingIn(queue);
  return [
    ...libraries.map(({ id, name, scanInterval, unavailable }): Draft<typeof job> => {
      const isRunning = scanning.has(id) || (scans && libraries.length === 1);
      return {
        id,
        name: `Scan ${name}`,
        link: libraryPage(lab, id),
        state: isRunning ? 'running' : unavailable ? 'failed' : 'scheduled',
        enabled: intervals[scanInterval] !== undefined,
        every: intervals[scanInterval],
        problem: unavailable ? 'Folder not found' : undefined,
        cannot: isRunning ? ['run'] : [],
      };
    }),
    {
      id: QUEUE,
      name: 'Tasks',
      link: pageAt(lab, '/settings/server'),
      state: waiting > 0 ? 'running' : 'succeeded',
      enabled: true,
      waiting,
      cannot: ['run'],
    },
  ];
}

async function scanLibrary(lab: Any, id: string): Promise<void> {
  const ended = () => metric(lab, 'komga.tasks.execution', `type:${SCAN}`, 'COUNT');
  const before = await ended();
  scanning.add(id);
  try {
    await lab.post(`/api/v1/libraries/${encodeURIComponent(id)}/scan`);
    lab.refresh('jobs');
    for (let round = 0; (await ended()) <= before; round++) await lab.sleep(round < 10 ? '1s' : '5s');
  } finally {
    scanning.delete(id);
  }
  for (const collector of ['jobs', 'counts', 'broken', 'added', 'library']) lab.refresh(collector);
}

async function collectCounts(lab: Any): Promise<Draft<typeof stat>[]> {
  const [series, books, users] = await Promise.all([
    metric(lab, 'komga.series'),
    metric(lab, 'komga.books'),
    lab.get<Row[]>('/api/v2/users'),
  ]);
  const rows: [id: string, name: string, value: number, path: string][] = [
    ['series', 'Series', series, '/libraries/all/series'],
    ['books', 'Books', books, '/libraries/all/books'],
    ['users', 'Users', users.length, '/settings/users'],
  ];
  return rows.map(([id, name, value, path], order) => ({
    ...{ id, name, value, unit: id, order: order + 1 },
    link: pageAt(lab, path),
  }));
}

const titleOf = ({ name, metadata }: Row) => String(metadata?.title || name);
const booksWith = async (lab: Any, condition: Row) => {
  const { content, totalElements } = await lab.post<Row>('/api/v1/books/list', { condition }, { query: { size: 3 } });
  return { count: Number(totalElements) || 0, titles: listOf<Row>(content).map(titleOf) };
};
const hasStatus = (value: string) => ({ mediaStatus: { operator: 'is', value } });

async function collectBroken(lab: Any): Promise<Draft<typeof issue>[]> {
  const isThere = { deleted: { operator: 'isFalse' } };
  const [failed, gone, libraries] = await Promise.all([
    booksWith(lab, { allOf: [isThere, { anyOf: [hasStatus('ERROR'), hasStatus('UNSUPPORTED')] }] }),
    booksWith(lab, { deleted: { operator: 'isTrue' } }),
    librariesOf(lab),
  ]);
  const closed = libraries.filter(({ unavailable }) => unavailable);
  const found: Broken[] = [
    {
      ...failed,
      ...{ id: 'failed', name: many(failed.count, 'failed book'), reason: 'Files cannot be read' },
      link: pageAt(lab, '/media-management/analysis'),
    },
    {
      ...gone,
      ...{ id: 'missing', name: many(gone.count, 'missing book'), reason: 'Files not found' },
      link: pageAt(lab, '/libraries/all/books'),
    },
    ...closed.map(
      ({ id, name, root }): Broken => ({
        ...{ id: `folder-${id}`, name: `Folder of ${name} not found`, count: 1, titles: [root] },
        ...{ reason: '', level: 'bad', link: libraryPage(lab, id) },
      }),
    ),
  ];
  return issuesOf(lab, found);
}

const newest = { sort: 'createdDate,desc', size: 40, deleted: false };
async function collectAdded(lab: Any): Promise<Draft<typeof event>[]> {
  const { content } = await lab.get<Row>('/api/v1/books', { query: newest });
  const dated = listOf<Row>(content).filter(({ created }) => timeOf(created));
  const groups = Map.groupBy(dated, (book) => `${book.seriesId}-${Math.floor(timeOf(book.created)! / DAY)}`);
  return [...groups].map(([id, books]) => {
    const [book] = books as [Row, ...Row[]];
    const isAlone = books.length === 1;
    return {
      id: `added-${id}`,
      name: isAlone ? titleOf(book) : `${book.seriesTitle}, ${many(books.length, 'book')}`,
      link: pageAt(lab, isAlone ? `/book/${book.id}` : `/series/${book.seriesId}`),
      ...{ at: timeOf(book.created)!, type: 'other' as const, reason: 'Added to the library', level: 'info' as const },
    };
  });
}

async function collectLibrary(lab: Any): Promise<Draft<typeof folder>[]> {
  const list: Draft<typeof folder>[] = [];
  for (const { id, name, root } of await librariesOf(lab)) {
    const [size, { content, totalElements }] = await Promise.all([
      metric(lab, 'komga.books.filesize', `library:${id}`),
      lab.get<Row>('/api/v1/books', { query: { library_id: id, sort: 'fileSize,desc', size: SHOWN } }),
    ]);
    const largest = listOf<Row>(content).map((book) => ({ name: titleOf(book), size: Number(book.sizeBytes) || 0 }));
    const items = Number(totalElements) || 0;
    const rest = items - largest.length;
    const shown = largest.reduce((sum, book) => sum + book.size, 0);
    list.push({
      ...{ id, name, type: 'books', path: root, items, scannedAt: Date.now(), link: libraryPage(lab, id) },
      size: Math.max(size, shown),
      largest: [
        ...largest,
        ...(rest > 0 ? [{ name: `${rest} more`, size: Math.max(0, size - shown), items: rest }] : []),
      ],
    });
  }
  return list;
}

export default definePlugin({
  id: 'komga',
  name: 'Komga',
  what: 'Comics, books, scans and failed files',
  about: 'Shows the size of every library, new books, files that failed and tasks that wait, and scans libraries.',
  group: 'Media',
  logo: 'komga',
  provides: { stat, job, issue, folder, event },
  finds: {
    images: ['ghcr.io/gotson/komga', 'gotson/komga'],
    charts: ['komga'],
    port: 25_600,
    probe: { path: '/api/v1/claim', contains: '"isClaimed"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:25600' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { 'X-API-Key': '{key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Sign in as an administrator and open *My Account*, then *API Keys*',
        'Select *Generate API key*, enter a comment and select *Generate*',
        'Copy the key. It is only shown once',
      ],
      access: 'Everything the administrator may do',
      why: 'Only an administrator can see tasks, sizes and failed files',
      wide: true,
      open: { label: 'Open API keys', path: '/account/api-keys' },
      docs: 'https://komga.org/docs/openapi/komga-api',
    },
    test: async (lab) => {
      const claim = await lab.get<Row>('/api/v1/claim').catch((error: unknown) => {
        if (error instanceof HostError && error.code === 'missing') return undefined;
        throw error;
      });
      if (claim?.isClaimed === undefined) throw new Error('There is no Komga at this address');
      const { roles } = await lab.get<Row>('/api/v2/users/me');
      if (!listOf<string>(roles).includes('ADMIN'))
        throw new Error('This key belongs to a user without admin rights. Create one as administrator');
      const { build } = await lab.get<Row>('/actuator/info');
      return { version: build?.version };
    },
  },
  watch: async (lab) => {
    for await (const { event: name, data } of lab.events('/sse/v1/events')) {
      if (name !== 'TaskQueueStatus') continue;
      const { countByType = {} } = JSON.parse(data) as { countByType?: Record<string, number> };
      const isChanged = JSON.stringify(countByType) !== JSON.stringify(queue);
      const isOver = waitingIn(countByType) === 0;
      queue = countByType;
      if (!isChanged) continue;
      lab.refresh('jobs');
      if (isOver) for (const collector of ['counts', 'broken', 'added']) lab.refresh(collector);
    }
  },
  collect: {
    jobs: { every: '5m', gives: ['job'], run: async (lab) => ({ job: await collectJobs(lab) }) },
    counts: { every: '15m', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab) }) },
    broken: { every: '15m', gives: ['issue'], run: async (lab) => ({ issue: await collectBroken(lab) }) },
    added: { every: '15m', gives: ['event'], run: async (lab) => ({ event: await collectAdded(lab) }) },
    library: { every: '6h', gives: ['folder'], run: async (lab) => ({ folder: await collectLibrary(lab) }) },
  },
  actions: {
    run: { on: 'job', timeout: '6h', run: (lab, { item }) => scanLibrary(lab, item.id) },
    scan: { on: 'folder', timeout: '6h', run: (lab, { item }) => scanLibrary(lab, item.id) },
  },
});
