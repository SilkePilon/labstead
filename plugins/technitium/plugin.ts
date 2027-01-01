import { adblock, type Draft, definePlugin, HostError, update } from '@labstead/sdk';
import { type Any, pageAt, type Row, timeOf } from '../_arr/api.ts';
import { readDomain } from '../_dns/domain.ts';
import { MOST, topClients, topDomains, whyBlocked } from '../_dns/questions.ts';
import { type Bucket, pastOf, rising } from '../_dns/rising.ts';

const HOUR = 3_600_000;
const DAY_AGE = 10 * 60_000;
const sources: Record<string, string> = {
  'blocked-zone': 'Blocked by a rule',
  'block-list-zone': 'On a block list',
  'advanced-blocking-app': 'Blocked by an app of the DNS server',
};

let isOld = false;
async function read(lab: Any, path: string, query: Row): Promise<Row> {
  const answer = await lab.get<Row>(`/api/${path}`, {
    query: isOld ? { ...query, token: lab.secret('token') } : query,
  });
  if (typeof answer !== 'object' || !answer?.status)
    throw new Error('There is no Technitium DNS Server at this address');
  return answer;
}
async function ask(lab: Any, path: string, query: Row = {}): Promise<Row> {
  let answer = await read(lab, path, query);
  if (answer.status === 'invalid-token' && !isOld) {
    isOld = true;
    answer = await read(lab, path, query);
    isOld = answer.status !== 'invalid-token';
  }
  if (answer.status === 'invalid-token') throw new HostError('login');
  if (answer.status === 'ok') return answer.response ?? answer;
  const why = String(answer.errorMessage ?? '');
  throw /access was denied/i.test(why) ? new HostError('denied') : new Error(why || 'The DNS server refuses this');
}

type Span = 'LastHour' | 'LastDay';
const statsOf = (lab: Any, type: Span) => ask(lab, 'dashboard/stats/get', { type, utc: true });
function bucketsOf({ mainChartData: { labels, datasets } }: Row): Bucket[] {
  const line = (name: string): number[] => (datasets as Row[]).find(({ label }) => label === name)?.data ?? [];
  const queries = line('Total');
  const blocked = line('Blocked');
  return (labels as string[]).map((label, index) => ({
    time: timeOf(label) ?? 0,
    queries: queries[index] ?? 0,
    blocked: blocked[index] ?? 0,
  }));
}
function joined(day: Bucket[], hour: Bucket[]): Bucket[] {
  const first = hour[0]?.time ?? Number.POSITIVE_INFINITY;
  const known = (from: number, field: 'queries' | 'blocked') =>
    hour.reduce((sum, one) => (one.time >= from && one.time < from + HOUR ? sum + one[field] : sum), 0);
  const older = day
    .filter(({ time }) => time < first)
    .map(({ time, queries, blocked }) => ({
      time,
      queries: Math.max(0, queries - known(time, 'queries')),
      blocked: Math.max(0, blocked - known(time, 'blocked')),
    }));
  return [...older, ...hour];
}
let day: { at: number; stats: Row } | undefined;
async function dayOf(lab: Any): Promise<Row> {
  if (!day || Date.now() - day.at > DAY_AGE) day = { at: Date.now(), stats: await statsOf(lab, 'LastDay') };
  return day.stats;
}
async function busiest(lab: Any): Promise<Row> {
  const stats = await statsOf(lab, 'LastDay');
  return (stats.topDomains as Row[]).length ? stats : statsOf(lab, 'LastHour');
}

async function setRule(lab: Any, side: 'allowed' | 'blocked', input: unknown) {
  const { domain } = readDomain(input);
  await ask(lab, `${side === 'allowed' ? 'blocked' : 'allowed'}/delete`, { domain });
  await ask(lab, `${side}/add`, { domain });
}

async function updatesOf(lab: Any): Promise<Draft<typeof update>[]> {
  if (lab.connection.app) return [];
  const latest = await ask(lab, 'user/checkForUpdate');
  if (!latest.updateAvailable) return [];
  return [
    {
      id: 'technitium',
      name: 'Technitium DNS Server',
      state: 'scheduled',
      type: 'appliance',
      installed: String(latest.currentVersion),
      available: String(latest.updateVersion),
      notesLink: latest.changeLogLink || undefined,
      cannot: ['updates'],
    },
  ];
}

export default definePlugin({
  id: 'technitium',
  name: 'Technitium DNS Server',
  what: 'Ad blocking and DNS queries',
  about: 'Shows how many DNS queries are blocked, pauses blocking, updates the block lists and allows single domains.',
  group: 'Network',
  popular: 40,
  logo: 'technitium',
  provides: { adblock, update },
  finds: {
    images: ['technitium/dns-server'],
    charts: ['technitium-dnsserver', 'technitium'],
    port: 5380,
    probe: { path: '/', contains: 'Technitium DNS Server' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:5380' },
      token: { type: 'secret', label: 'API token' },
    },
    headers: { Authorization: 'Bearer {token}' },
    guide: {
      get: 'Create API token',
      steps: [
        'Open *Administration*, then *Sessions*',
        'Select *Create Token*, choose a user and enter a name',
        'Copy the token. It is only shown once',
      ],
      access: 'What the chosen user may do',
      why: 'A user in the group DNS Administrators can do everything here',
      docs: 'https://github.com/TechnitiumSoftware/DnsServer/blob/master/APIDOCS.md',
    },
    test: async (lab) => {
      const { info } = await ask(lab, 'user/session/get');
      const may = (part: string, right: string) => Boolean(info.permissions?.[part]?.[right]);
      if (!may('Dashboard', 'canView')) throw new HostError('denied', 'This user may not see the dashboard');
      const settings = may('Settings', 'canModify');
      const rules = may('Allowed', 'canModify') && may('Blocked', 'canModify');
      return {
        name: 'Technitium DNS Server',
        version: String(info.version),
        cannot: [
          ...(settings ? [] : ['pause', 'resume', 'refresh']),
          ...(rules && may('Allowed', 'canDelete') && may('Blocked', 'canDelete')
            ? []
            : ['allowDomain', 'blockDomain']),
          ...(may('Cache', 'canDelete') ? [] : ['flush']),
        ],
      };
    },
  },
  collect: {
    status: {
      every: '30s',
      gives: ['adblock'],
      run: async (lab) => {
        const [settings, past, now] = await Promise.all([
          ask(lab, 'settings/get').catch((error: unknown) => {
            if (error instanceof HostError && error.code === 'denied') return undefined;
            throw error;
          }),
          dayOf(lab),
          statsOf(lab, 'LastHour'),
        ]);
        const paused = settings?.enableBlocking === false;
        const until = paused ? timeOf(settings.temporaryDisableBlockingTill) : undefined;
        const { stats } = now;
        return {
          adblock: {
            id: 'technitium',
            name: lab.connection.name,
            logo: 'technitium',
            link: pageAt(lab, '/'),
            state: paused ? 'stopped' : 'running',
            pausedUntil: until && until > Date.now() ? until : undefined,
            clients: Math.max(past.stats.totalClients, stats.totalClients),
            listed: stats.blockListZones + stats.blockedZones,
            ...(await rising(lab, joined(bucketsOf(past), bucketsOf(now)))),
          },
        };
      },
    },
    updates: { every: '6h', gives: ['update'], run: async (lab) => ({ update: await updatesOf(lab) }) },
  },
  actions: {
    pause: {
      on: 'adblock',
      run: async (lab, { input }) => {
        if (input.time) {
          const minutes = Math.max(1, Math.round(input.time / 60_000));
          await ask(lab, 'settings/temporaryDisableBlocking', { minutes });
        } else await ask(lab, 'settings/set', { enableBlocking: false });
        lab.refresh('status');
      },
    },
    resume: {
      on: 'adblock',
      run: async (lab) => {
        await ask(lab, 'settings/set', { enableBlocking: true });
        lab.refresh('status');
      },
    },
    refresh: {
      on: 'adblock',
      run: async (lab) => {
        await ask(lab, 'settings/forceUpdateBlockLists');
        lab.note('The server downloads the lists in the background');
      },
    },
    allowDomain: { on: 'adblock', run: (lab, { input }) => setRule(lab, 'allowed', input.domain) },
    blockDomain: { on: 'adblock', run: (lab, { input }) => setRule(lab, 'blocked', input.domain) },
    flush: {
      name: 'Clear cache',
      icon: 'broom',
      on: 'adblock',
      permission: 'devices',
      what: 'Removes all remembered DNS answers.',
      busy: 'Clearing…',
      done: 'Cleared',
      run: async (lab) => {
        await ask(lab, 'cache/flush');
      },
    },
  },
  questions: {
    domains: topDomains(async (lab) => {
      const { topDomains: asked, topBlockedDomains: stopped } = await busiest(lab);
      const blocked = (stopped as Row[]).slice(0, MOST);
      const known = new Set(blocked.map(({ name }) => name));
      const rows = (list: Row[], isBlocked: boolean) =>
        list.map(({ name, hits }) => ({ domain: String(name), queries: Number(hits), blocked: isBlocked }));
      return [
        ...rows(blocked, true),
        ...rows(
          (asked as Row[]).filter(({ name }) => !known.has(name)),
          false,
        ),
      ];
    }),
    clients: topClients(async (lab) => {
      const { topClients: clients } = await busiest(lab);
      return (clients as Row[])
        .slice(0, MOST)
        .map(({ name, domain, hits }) => ({ name: domain || name, ip: name, queries: hits }));
    }),
    why: whyBlocked(async (lab, domain) => {
      const { result } = await ask(lab, 'dnsClient/resolve', {
        server: 'this-server',
        domain,
        type: 'A',
        protocol: 'Udp',
      });
      const option = ((result?.EDNS?.Options ?? []) as Row[]).find(({ Data: data }) => data?.InfoCode === 'Blocked');
      if (!option) return { blocked: false, reason: 'Not on a list' };
      const parts = Object.fromEntries(
        String(option.Data.ExtraText ?? '')
          .split('; ')
          .map((part) => [part.slice(0, part.indexOf('=')), part.slice(part.indexOf('=') + 1)]),
      );
      return {
        blocked: true,
        reason: sources[parts.source ?? ''] ?? 'Blocked',
        list: parts.blockListUrl,
        rule: parts.domain,
      };
    }),
  },
  history: {
    on: ['adblock'],
    read: async (lab, { field }) => pastOf(bucketsOf(await statsOf(lab, 'LastDay')), field, HOUR),
  },
});
