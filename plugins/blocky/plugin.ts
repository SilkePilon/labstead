import { adblock, definePlugin, HostError } from '@labstead/sdk';
import { type Any, pageAt, type Row, timeOf } from '../_arr/api.ts';
import { MOST, topClients, topDomains, whyBlocked } from '../_dns/questions.ts';
import { type Bucket, pastOf, rising } from '../_dns/rising.ts';
import { readMetrics } from './src/metrics.ts';

const HOUR = 3_600_000;
const reasons: Record<string, string> = {
  CUSTOMDNS: 'Has an own answer',
  HOSTSFILE: 'In the hosts file',
  CONDITIONAL: 'Goes to another DNS server',
  FILTERED: 'This type of query is filtered',
  SPECIAL: 'Reserved name',
};

const isAway = (error: unknown) =>
  error instanceof HostError && (error.code === 'missing' || error.code === 'service' || error.code === 'limit');
const statsOf = (lab: Any): Promise<Row | undefined> =>
  lab.get<Row>('/api/stats').catch((error: unknown) => {
    if (isAway(error)) return undefined;
    throw error;
  });
const knownStats = async (lab: Any): Promise<Row> => {
  const stats = await statsOf(lab);
  if (!stats) throw new Error('Turn on statistics in the configuration of Blocky');
  return stats;
};
const bucketsOf = ({ perHour }: Row): Bucket[] =>
  ((perHour ?? []) as Row[]).map(({ hour, queries, blocked }) => ({ time: timeOf(hour) ?? 0, queries, blocked }));
async function metricsOf(lab: Any) {
  const text = await lab.get<string>('/metrics').catch((error: unknown) => {
    if (isAway(error)) return '';
    throw error;
  });
  const read = readMetrics(String(text));
  if (!read) throw new Error('Turn on statistics or prometheus in the configuration of Blocky');
  return read;
}
const countsOf = async (lab: Any, stats: Row) => ({
  ...(await rising(lab, bucketsOf(stats))),
  clients: stats.topClients.length || undefined,
  listed: Object.values(stats.lists?.denylist ?? {}).reduce<number>((sum, count) => sum + Number(count), 0),
});

export default definePlugin({
  id: 'blocky',
  name: 'Blocky',
  what: 'Ad blocking and DNS queries',
  about: 'Shows how many DNS queries are blocked, pauses blocking and updates the block lists.',
  group: 'Network',
  popular: 28,
  logo: 'blocky',
  provides: { adblock },
  finds: {
    images: ['spx01/blocky', 'ghcr.io/0xerr0r/blocky'],
    charts: ['blocky'],
    port: 4000,
    probe: { path: '/api/blocking/status', contains: '"enabled"' },
  },
  connect: {
    fields: { address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:4000' } },
    test: async (lab) => {
      const status = await lab.get<Row>('/api/blocking/status');
      if (typeof status?.enabled !== 'boolean') throw new Error('There is no Blocky at this address');
      if (!(await statsOf(lab))) await metricsOf(lab);
      const page = await lab.get<string>('/').catch(() => '');
      return { name: 'Blocky', version: /Version v?(\d+\.\d+(?:\.\d+)?)/.exec(String(page))?.[1] };
    },
  },
  collect: {
    status: {
      every: '30s',
      run: async (lab) => {
        const [{ enabled, autoEnableInSec: left }, stats] = await Promise.all([
          lab.get<Row>('/api/blocking/status'),
          statsOf(lab),
        ]);
        return {
          adblock: {
            id: 'blocky',
            name: lab.connection.name,
            logo: 'blocky',
            link: pageAt(lab, '/'),
            state: enabled ? 'running' : 'stopped',
            pausedUntil: !enabled && left ? Date.now() + left * 1000 : undefined,
            ...(stats ? await countsOf(lab, stats) : await metricsOf(lab)),
          },
        };
      },
    },
  },
  actions: {
    pause: {
      on: 'adblock',
      run: async (lab, { input }) => {
        const duration = input.time ? `${Math.max(1, Math.round(input.time / 1000))}s` : undefined;
        await lab.get('/api/blocking/disable', { query: { duration } });
        lab.refresh('status');
      },
    },
    resume: {
      on: 'adblock',
      run: async (lab) => {
        await lab.get('/api/blocking/enable');
        lab.refresh('status');
      },
    },
    refresh: {
      on: 'adblock',
      timeout: '5m',
      run: async (lab) => {
        await lab.post('/api/lists/refresh', undefined, { timeout: '5m' });
        lab.refresh('status');
      },
    },
    flush: {
      name: 'Clear cache',
      icon: 'broom',
      on: 'adblock',
      permission: 'devices',
      what: 'Removes all remembered DNS answers.',
      busy: 'Clearing…',
      done: 'Cleared',
      run: async (lab) => {
        await lab.post('/api/cache/flush');
      },
    },
  },
  questions: {
    domains: topDomains(async (lab) => {
      const { topDomains: asked, topBlockedDomains: stopped } = await knownStats(lab);
      const known = new Set((stopped as Row[]).map(({ name }) => name));
      const rows = (list: Row[], blocked: boolean) =>
        list.slice(0, MOST).map(({ name, count }) => ({ domain: String(name), queries: Number(count), blocked }));
      return [
        ...rows(stopped, true),
        ...rows(
          (asked as Row[]).filter(({ name }) => !known.has(name)),
          false,
        ),
      ];
    }),
    clients: topClients(async (lab) =>
      ((await knownStats(lab)).topClients as Row[])
        .slice(0, MOST)
        .map(({ name, count }) => ({ name: String(name), queries: Number(count) })),
    ),
    why: whyBlocked(async (lab, domain) => {
      const { responseType: type, reason } = await lab.post<Row>('/api/query', { query: domain, type: 'A' });
      const [, list, rule] = /^BLOCKED[^(]*\(([^:)]+)(?::\s*([^)]+))?\)/.exec(String(reason)) ?? [];
      if (type === 'BLOCKED' || list) return { blocked: true, reason: 'On a block list', list, rule };
      return { blocked: false, reason: reasons[type] ?? 'Not on a list' };
    }),
  },
  history: {
    on: ['adblock'],
    read: async (lab, { field }) => pastOf(bucketsOf((await statsOf(lab)) ?? {}), field, HOUR),
  },
});
