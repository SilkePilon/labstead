import { type Draft, definePlugin, issue, job, stat } from '@labstead/sdk';
import { openSince } from '../_daily/issues.ts';
import { type Any, many, pageAt, type Row, sumOf, timeOf } from '../_media/api.ts';

const FAILED_TIMES = 3;

async function collectUnread(lab: Any): Promise<Draft<typeof stat>[]> {
  const { unreads } = await lab.get<{ unreads: Record<string, number> | null }>('/v1/feeds/counters');
  const value = sumOf(Object.values(unreads ?? {}));
  return [{ id: 'unread', name: 'Unread', value, unit: 'articles', order: 1, link: pageAt(lab, '/unread') }];
}

const times = (feeds: Row[], field: string) => feeds.flatMap((feed) => timeOf(feed[field]) ?? []);

async function collectFeeds(lab: Any) {
  const feeds = (await lab.get<Row[] | null>('/v1/feeds', { timeout: '20s' })) ?? [];
  const active = feeds.filter(({ disabled }) => !disabled);
  const failing = active.filter(({ parsing_error_count: count }) => count >= FAILED_TIMES);
  const working = active.filter((feed) => !failing.includes(feed));
  const checked = times(feeds, 'checked_at');
  const next = times(working, 'next_check_at');
  const link = pageAt(lab, '/feeds');
  const refresh: Draft<typeof job> = {
    id: 'refresh',
    name: 'Refresh of feeds',
    state: checked.length ? 'succeeded' : 'scheduled',
    enabled: true,
    lastAt: checked.length ? Math.max(...checked) : undefined,
    nextAt: next.length ? Math.max(Math.min(...next), Date.now()) : undefined,
    link,
  };
  return {
    stat: [{ id: 'feeds', name: 'Feeds', value: feeds.length, unit: 'feeds', order: 2, link }],
    job: feeds.length ? [refresh] : [],
    issue: await openSince(
      lab,
      failing.length
        ? [
            {
              id: 'failing',
              name: many(failing.length, 'feed fails', 'feeds fail'),
              why: `Miniflux stopped after ${FAILED_TIMES} failed tries`,
              level: 'look',
              count: failing.length,
              link,
            },
          ]
        : [],
    ),
  };
}

export default definePlugin({
  id: 'miniflux',
  name: 'Miniflux',
  what: 'Unread articles and feeds that fail',
  about:
    'Shows how many articles are unread and how many feeds fail, and refreshes feeds. Never reads titles or articles.',
  group: 'Other',
  popular: 47,
  logo: 'miniflux',
  provides: { stat, job, issue },
  finds: {
    images: ['miniflux/miniflux', 'ghcr.io/miniflux/miniflux', 'quay.io/miniflux/miniflux'],
    charts: ['miniflux'],
    port: 8080,
    probe: { path: '/', contains: '- Miniflux</title>' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8080' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { 'X-Auth-Token': '{key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Open *Settings*, then *API Keys*',
        'Select *Create a new API key* and enter a label',
        'Select *Save* and copy the key',
      ],
      access: 'Everything of this account',
      wide: true,
      why: 'Miniflux has no keys that only read',
      open: { label: 'Open API keys', path: '/keys' },
      docs: 'https://miniflux.app/docs/api.html#authentication',
    },
    test: async (lab) => {
      const { version } = await lab.get<Row>('/v1/version');
      if (!version) throw new Error('There is no Miniflux at this address');
      return { version };
    },
  },
  collect: {
    unread: { every: '2m', gives: ['stat'], run: async (lab) => ({ stat: await collectUnread(lab) }) },
    feeds: { every: '10m', gives: ['stat', 'job', 'issue'], run: collectFeeds },
  },
  actions: {
    run: {
      on: 'job',
      run: async (lab) => {
        await lab.put('/v1/feeds/refresh');
        lab.step('Refreshing feeds…');
        await lab.sleep('2s');
        lab.refresh();
      },
    },
  },
});
