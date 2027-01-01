import { type Draft, definePlugin, HttpError, issue, stat } from '@labstead/sdk';
import { openSince } from '../_daily/issues.ts';
import { type Any, HOUR, many, pageAt, type Row, timeOf } from '../_media/api.ts';

const API = '/api/v1';
const NEWEST = 50;
const PER_PAGE = 100;
const MOST_PAGES = 5;
const LONG = HOUR;

interface Page {
  bookmarks: Row[];
  nextCursor: string | null;
}

async function collectCounts(lab: Any): Promise<Draft<typeof stat>[]> {
  const { numBookmarks: all, numArchived: archived } = await lab.get<Row>(`${API}/users/me/stats`);
  const unit = 'links';
  return [
    { id: 'open', name: 'To read', value: all - archived, unit, order: 1, link: pageAt(lab, '/dashboard/bookmarks') },
    { id: 'all', name: 'Bookmarks', value: all, unit, order: 2, link: pageAt(lab, '/dashboard/bookmarks') },
    { id: 'archived', name: 'Archived', value: archived, unit, order: 3, link: pageAt(lab, '/dashboard/archive') },
  ];
}

async function countBroken(lab: Any): Promise<number | undefined> {
  let count = 0;
  let cursor: string | null = null;
  for (let page = 0; page < MOST_PAGES; page++) {
    const query: Row = { q: 'is:broken', limit: PER_PAGE, includeContent: false, ...(cursor ? { cursor } : {}) };
    const answer: Page | undefined = await lab
      .get<Page>(`${API}/bookmarks/search`, { query })
      .catch((error: unknown) => {
        if (error instanceof HttpError && error.status === 500 && !page) return undefined;
        throw error;
      });
    if (!answer) return undefined;
    count += answer.bookmarks.length;
    cursor = answer.nextCursor;
    if (!cursor) break;
  }
  return count;
}

const isPending = ({ content, taggingStatus }: Row) =>
  content?.crawlStatus === 'pending' || taggingStatus === 'pending';

async function collectIssues(lab: Any) {
  const [{ feeds }, newest] = await Promise.all([
    lab.get<{ feeds: Row[] }>(`${API}/feeds`),
    lab.get<Page>(`${API}/bookmarks`, { query: { limit: NEWEST, includeContent: false } }),
  ]);
  const failing = feeds.filter(({ enabled, lastFetchedStatus: status }) => enabled && status === 'failure').length;
  const stuck = newest.bookmarks.filter(
    (link) => isPending(link) && (timeOf(link.modifiedAt ?? link.createdAt) ?? Date.now()) < Date.now() - LONG,
  ).length;
  return openSince(lab, [
    ...(failing
      ? [
          {
            id: 'feeds',
            name: many(failing, 'feed fails', 'feeds fail'),
            why: 'The last fetch failed',
            level: 'look' as const,
            count: failing,
            link: pageAt(lab, '/settings/feeds'),
          },
        ]
      : []),
    ...(stuck
      ? [
          {
            id: 'stuck',
            name: many(stuck, 'link waits', 'links wait'),
            why: 'Not processed for more than 1 hour',
            level: 'look' as const,
            count: stuck,
            link: pageAt(lab, '/admin/background_jobs'),
          },
        ]
      : []),
  ]);
}

export default definePlugin({
  id: 'karakeep',
  name: 'Karakeep',
  what: 'Saved links, broken links and feeds that fail',
  about: 'Shows how many links are saved, wait for reading or no longer work, and feeds that fail. Never shows titles.',
  group: 'Other',
  popular: 52,
  logo: 'karakeep',
  provides: { stat, issue },
  finds: {
    images: ['ghcr.io/karakeep-app/karakeep', 'ghcr.io/hoarder-app/hoarder'],
    charts: ['karakeep', 'hoarder'],
    port: 3000,
    probe: { path: '/signin', contains: '<title>Karakeep' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:3000' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { Authorization: 'Bearer {key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Open *Settings*, then *API keys*, and select *New API key*',
        'Choose *Limited scopes*',
        'Choose *Read* for *Bookmarks*, *Feeds* and *User account*',
        'Create the key and copy it',
      ],
      access: 'Read only',
      open: { label: 'Open API keys', path: '/settings/api-keys' },
      docs: 'https://docs.karakeep.app/api/karakeep-api',
    },
    test: async (lab) => {
      const [{ version }, { numBookmarks: count }] = await Promise.all([
        lab.get<Row>('/api/version', { ok: [404] }),
        lab.get<Row>(`${API}/users/me/stats`),
      ]);
      if (count === undefined) throw new Error('There is no Karakeep at this address');
      return { version };
    },
  },
  collect: {
    counts: { every: '10m', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab) }) },
    issues: { every: '10m', gives: ['issue'], run: async (lab) => ({ issue: await collectIssues(lab) }) },
    broken: {
      every: '6h',
      gives: ['stat'],
      run: async (lab) => {
        const value = await countBroken(lab);
        if (value === undefined) return { stat: [] };
        const link = pageAt(lab, '/settings/broken-links');
        return { stat: { id: 'broken', name: 'Broken links', value, unit: 'links', order: 4, link } };
      },
    },
  },
});
