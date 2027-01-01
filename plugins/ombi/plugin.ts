import { type Draft, definePlugin, request, stat } from '@labstead/sdk';
import { type Any, pageAt, type Row, timeOf } from '../_arr/api.ts';

const MOST = 50;
const sorts = {
  movie: { list: 'movie', act: '/api/v1/Request/movie', type: 'movie' },
  tv: { list: 'tv', act: '/api/v1/Request/tv', type: 'series' },
  album: { list: 'album', act: '/api/v1/request/music', type: 'music' },
} as const;
type Sort = keyof typeof sorts;

const readList = async (lab: Any, sort: Sort): Promise<Row[]> => {
  const { collection } = await lab.get<{ collection: Row[] | null }>(
    `/api/v2/Requests/${sorts[sort].list}/${MOST}/0/requestedDate/desc`,
  );
  return collection ?? [];
};

const noteOf = (sort: Sort, row: Row) => {
  if (sort === 'album') return row.artistName || undefined;
  const numbers = ((row.seasonRequests as Row[] | undefined) ?? []).map(({ seasonNumber }) => seasonNumber);
  const parts = [
    row.available ? 'Available' : undefined,
    row.denied && row.deniedReason ? String(row.deniedReason) : undefined,
    numbers.length ? `${numbers.length === 1 ? 'Season' : 'Seasons'} ${numbers.join(', ')}` : undefined,
    row.is4kRequest ? '4K' : undefined,
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : undefined;
};

const itemOf = (lab: Any, sort: Sort, row: Row): Draft<typeof request> => {
  const parent: Row = row.parentRequest ?? row;
  const pages: Record<Sort, string> = {
    movie: `/details/movie/${row.theMovieDbId}`,
    tv: `/details/tv/${parent.externalProviderId}`,
    album: `/details/artist/${row.foreignArtistId}`,
  };
  const { requestedUser: user } = row;
  const state = row.denied ? 'declined' : row.approved ? 'approved' : 'pending';
  return {
    id: `${sort}-${row.id}`,
    name: String(parent.title),
    link: pageAt(lab, pages[sort]),
    state,
    type: sorts[sort].type,
    user: row.requestedByAlias || user?.alias || user?.userName || undefined,
    requestedAt: timeOf(row.requestedDate),
    note: noteOf(sort, row),
    cannot: state === 'pending' ? [] : ['approve', 'decline'],
  };
};

async function collectRequests(lab: Any): Promise<Draft<typeof request>[]> {
  const lists = await Promise.all(
    (Object.keys(sorts) as Sort[]).map(async (sort) =>
      (await readList(lab, sort)).map((row) => itemOf(lab, sort, row)),
    ),
  );
  return lists.flat();
}

async function answer(lab: Any, id: string, word: 'approve' | 'deny', reason?: string): Promise<void> {
  const [sort, number] = id.split('-') as [Sort, string];
  const path = `${sorts[sort].act}/${word}`;
  const body = { id: Number(number), ...(word === 'deny' ? { reason: reason ?? '' } : {}) };
  const done = await (word === 'deny' ? lab.put<Row>(path, body) : lab.post<Row>(path, body));
  if (done?.isError || done?.result === false)
    throw new Error(String(done.errorMessage || done.message || 'Ombi refused this'));
  lab.refresh();
}

export default definePlugin({
  id: 'ombi',
  name: 'Ombi',
  what: 'Requests for movies, series and music',
  about: 'Shows what people asked for, and approves or declines it.',
  group: 'Media',
  popular: 33,
  logo: 'ombi',
  provides: { request, stat },
  finds: {
    images: ['lscr.io/linuxserver/ombi', 'linuxserver/ombi', 'ghcr.io/linuxserver/ombi', 'ghcr.io/hotio/ombi'],
    charts: ['ombi'],
    port: 3579,
    probe: { path: '/', contains: '<title>Ombi</title>' },
    unlock: [{ field: 'key', file: '/config/OmbiSettings.db', pattern: '"ApiKey":"([0-9a-f]{32})"' }],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:3579' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { ApiKey: '{key}' },
    guide: {
      get: 'Get API key',
      steps: ['Open *Settings*, then *Configuration* and *General*', 'Copy the text next to *Api Key*'],
      access: 'Everything in Ombi',
      why: 'Ombi has one key, and it allows everything',
      wide: true,
      open: { label: 'Open settings', path: '/Settings/Ombi' },
      docs: 'https://docs.ombi.app/info/api-information/',
    },
    test: async (lab) => {
      const about = await lab.get<Row | string>('/api/v1/Settings/about');
      if (typeof about !== 'object' || !about?.version) throw new Error('There is no Ombi at this address');
      return { name: 'Ombi', version: String(about.version) };
    },
  },
  collect: {
    requests: { every: '1m', gives: ['request'], run: async (lab) => ({ request: await collectRequests(lab) }) },
    counts: {
      every: '15m',
      gives: ['stat'],
      run: async (lab) => {
        const { pending = 0, approved = 0, available = 0, denied = 0 } = await lab.get<Row>('/api/v1/Request/count');
        const all = pending + approved + available + denied;
        return {
          stat: [
            { id: 'pending', name: 'Pending requests', value: pending, unit: 'pending', order: 1 },
            { id: 'requests', name: 'Requests', value: all, unit: 'requests', order: 2 },
          ],
        };
      },
    },
  },
  actions: {
    approve: { on: 'request', when: { state: ['pending'] }, run: (lab, { item }) => answer(lab, item.id, 'approve') },
    decline: {
      on: 'request',
      when: { state: ['pending'] },
      run: (lab, { item, input }) => answer(lab, item.id, 'deny', input.reason),
    },
  },
});
