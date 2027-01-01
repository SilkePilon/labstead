import { type Draft, definePlugin, HostError, issue, request, stat } from '@labstead/sdk';
import { type Any, pageAt, type Row, timeOf } from '../_arr/api.ts';

const API = '/api/v1';
const PENDING = 50;
const RECENT = 20;
const TITLES = 'titles';
const MOST_TITLES = 500;
const states = { 1: 'pending', 2: 'approved', 3: 'declined', 4: 'approved', 5: 'approved' } as const;
const FAILED = 4;
const problems: Record<number, string> = { 1: 'Video', 2: 'Audio', 3: 'Subtitles' };
const manages = (permissions: number) => (permissions & 2) !== 0 || (permissions & 16) !== 0;

const keyOf = ({ mediaType, tmdbId }: Row) => `${mediaType === 'tv' ? 'tv' : 'movie'}/${tmdbId}`;
async function titlesOf(lab: Any, media: Row[]): Promise<Record<string, string>> {
  const known = (await lab.keep.get<Record<string, string>>(TITLES)) ?? {};
  const open = [...new Set(media.map(keyOf))].filter((key) => known[key] === undefined);
  const found = await Promise.all(
    open.map(async (key) => {
      const { title, name } = await lab.get<Row>(`${API}/${key}`).catch((error: unknown) => {
        if (error instanceof HostError && ['missing', 'service'].includes(error.code)) return {} as Row;
        throw error;
      });
      return [key, title ?? name] as const;
    }),
  );
  const fresh = found.filter((entry): entry is [string, string] => typeof entry[1] === 'string');
  if (!fresh.length) return known;
  const all = Object.fromEntries([...Object.entries(known), ...fresh].slice(-MOST_TITLES));
  await lab.keep.set(TITLES, all);
  return all;
}

const noteOf = ({ status, media, is4k, seasons = [] }: Row) => {
  const available = is4k ? media.status4k : media.status;
  const numbers = (seasons as Row[]).map(({ seasonNumber }) => seasonNumber);
  const parts = [
    status === FAILED ? 'Not added to the library manager' : available === 5 ? 'Available' : undefined,
    numbers.length ? `${numbers.length === 1 ? 'Season' : 'Seasons'} ${numbers.join(', ')}` : undefined,
    is4k ? '4K' : undefined,
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : undefined;
};

async function collectRequests(lab: Any): Promise<Draft<typeof request>[]> {
  const read = (filter: string, take: number) =>
    lab.get<{ results: Row[] }>(`${API}/request`, { query: { take, skip: 0, filter, sort: 'added' } });
  const [pending, recent] = await Promise.all([read('pending', PENDING), read('all', RECENT)]);
  const rows = [...new Map([...pending.results, ...recent.results].map((row) => [row.id, row])).values()];
  const titles = await titlesOf(
    lab,
    rows.map(({ media }) => media),
  );
  return rows.map((row): Draft<typeof request> => {
    const key = keyOf(row.media);
    const state = states[row.status as keyof typeof states] ?? 'pending';
    return {
      id: String(row.id),
      name: titles[key] ?? 'Unknown title',
      link: pageAt(lab, `/${key}`),
      state,
      type: row.media.mediaType === 'tv' ? 'series' : 'movie',
      user: row.requestedBy?.displayName || row.requestedBy?.username || undefined,
      requestedAt: timeOf(row.createdAt),
      note: noteOf(row),
      cannot: [...(state === 'pending' ? [] : ['approve', 'decline']), ...(row.status === FAILED ? [] : ['retry'])],
    };
  });
}

async function collectIssues(lab: Any): Promise<Draft<typeof issue>[]> {
  const { results } = await lab.get<{ results: Row[] }>(`${API}/issue`, {
    query: { take: 20, skip: 0, filter: 'open' },
  });
  const titles = await titlesOf(
    lab,
    results.map(({ media }) => media),
  );
  return results.map((row) => ({
    id: String(row.id),
    name: `${titles[keyOf(row.media)] ?? 'Unknown title'}: ${(problems[row.issueType] ?? 'Other').toLowerCase()} problem`,
    why: row.createdBy?.displayName ? `Reported by ${row.createdBy.displayName}` : undefined,
    link: pageAt(lab, `/issues/${row.id}`),
    level: 'look',
    since: timeOf(row.createdAt) ?? Date.now(),
    cannot: ['mute', 'unmute'],
  }));
}

const answer = async (lab: Any, id: string, word: 'approve' | 'decline' | 'retry') => {
  await lab.post(`${API}/request/${id}/${word}`);
  lab.refresh();
};

export default definePlugin({
  id: 'seerr',
  name: 'Seerr',
  what: 'Requests for movies and series',
  about:
    'Shows requests and reported problems, and approves or declines them. Works with Jellyseerr and Overseerr too.',
  group: 'Media',
  popular: 74,
  logo: 'seerr',
  provides: { request, stat, issue },
  finds: {
    images: [
      'ghcr.io/seerr-team/seerr',
      'seerr/seerr',
      'ghcr.io/hotio/seerr',
      'fallenbagel/jellyseerr',
      'ghcr.io/fallenbagel/jellyseerr',
      'ghcr.io/hotio/jellyseerr',
      'sctx/overseerr',
      'ghcr.io/sct/overseerr',
      'lscr.io/linuxserver/overseerr',
      'linuxserver/overseerr',
      'ghcr.io/hotio/overseerr',
    ],
    charts: ['seerr', 'seerr-chart', 'jellyseerr', 'jellyseerr-chart', 'overseerr'],
    port: 5055,
    probe: { path: '/api/v1/status', contains: '"commitTag"' },
    unlock: [
      { field: 'key', env: 'API_KEY' },
      { field: 'key', file: '/app/config/settings.json', pattern: '"main":\\s*\\{[^}]*?"apiKey":\\s*"([^"]+)"' },
      { field: 'key', file: '/config/settings.json', pattern: '"main":\\s*\\{[^}]*?"apiKey":\\s*"([^"]+)"' },
    ],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:5055' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { 'X-Api-Key': '{key}' },
    guide: {
      get: 'Get API key',
      steps: ['Open *Settings*, then *General*', 'Copy the text next to *API Key*'],
      access: 'Everything in Seerr',
      why: 'Seerr has one key, and it acts as the owner',
      wide: true,
      open: { label: 'Open settings', path: '/settings/main' },
      docs: 'https://docs.seerr.dev/using-seerr/settings/general',
    },
    test: async (lab) => {
      const [status, settings] = await Promise.all([
        lab.get<Row | string>(`${API}/status`),
        lab.get<Row | string>(`${API}/settings/public`),
      ]);
      if (typeof status !== 'object' || !status?.version || typeof settings !== 'object')
        throw new Error('There is no Seerr at this address');
      if (settings.initialized === false) throw new Error('Finish the setup of Seerr in the browser first');
      const me = await lab.get<Row>(`${API}/auth/me`).catch((error: unknown) => {
        throw error instanceof HostError && error.code === 'denied' ? new HostError('login') : error;
      });
      return {
        name: settings.applicationTitle || 'Seerr',
        version: String(status.version),
        cannot: manages(Number(me.permissions)) ? [] : ['approve', 'decline', 'retry', 'resolve'],
      };
    },
  },
  collect: {
    requests: { every: '1m', gives: ['request'], run: async (lab) => ({ request: await collectRequests(lab) }) },
    counts: {
      every: '15m',
      gives: ['stat'],
      run: async (lab) => {
        const { pending = 0, total = 0 } = await lab.get<Row>(`${API}/request/count`);
        return {
          stat: [
            { id: 'pending', name: 'Pending requests', value: pending, unit: 'pending', order: 1 },
            { id: 'requests', name: 'Requests', value: total, unit: 'requests', order: 2 },
          ],
        };
      },
    },
    issues: { every: '5m', gives: ['issue'], run: async (lab) => ({ issue: await collectIssues(lab) }) },
  },
  actions: {
    approve: { on: 'request', when: { state: ['pending'] }, run: (lab, { item }) => answer(lab, item.id, 'approve') },
    decline: { on: 'request', when: { state: ['pending'] }, run: (lab, { item }) => answer(lab, item.id, 'decline') },
    retry: {
      on: 'request',
      name: 'Add again',
      what: 'Sends the request to the library manager again.',
      icon: 'sync',
      permission: 'requests',
      busy: 'Adding…',
      done: 'Added',
      run: (lab, { item }) => answer(lab, item.id, 'retry'),
    },
    resolve: {
      on: 'issue',
      run: async (lab, { item }) => {
        await lab.post(`${API}/issue/${item.id}/resolved`);
        lab.refresh('issues');
      },
    },
  },
});
