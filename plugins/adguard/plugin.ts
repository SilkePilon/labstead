import { adblock, type Draft, definePlugin, update } from '@labstead/sdk';
import { type Any, pageAt, type Row, timeOf } from '../_arr/api.ts';
import { readDomain } from '../_dns/domain.ts';
import { MOST, topClients, topDomains, whyBlocked } from '../_dns/questions.ts';
import { type Bucket, pastOf, rising } from '../_dns/rising.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const reasons: Record<string, string> = {
  NotFilteredNotFound: 'Not on a list',
  NotFilteredWhiteList: 'Allowed by a rule',
  FilteredBlackList: 'On a block list',
  FilteredSafeBrowsing: 'Blocked as unsafe',
  FilteredParental: 'Blocked as adult content',
  FilteredInvalid: 'Invalid query',
  FilteredSafeSearch: 'Changed to safe search',
  FilteredBlockedService: 'Belongs to a blocked service',
};

async function statusOf(lab: Any): Promise<Row> {
  const status = await lab.get<Row>('/control/status');
  if (typeof status !== 'object' || !status?.version) throw new Error('There is no AdGuard Home at this address');
  return status;
}
const statsOf = (lab: Any) => lab.get<Row>('/control/stats', { query: { recent: DAY } });
const bucketsOf = (stats: Row, now = Date.now()): Bucket[] => {
  const size = stats.time_units === 'days' ? DAY : HOUR;
  const last = Math.floor(now / size) * size;
  const queries = stats.dns_queries as number[];
  return queries.map((count, index) => ({
    time: last - (queries.length - 1 - index) * size,
    queries: count,
    blocked:
      stats.blocked_filtering[index] +
      (stats.replaced_safebrowsing?.[index] ?? 0) +
      (stats.replaced_parental?.[index] ?? 0),
  }));
};
const pairs = (list: Record<string, number>[]) => list.flatMap((entry) => Object.entries(entry)).slice(0, MOST);

async function setRule(lab: Any, side: 'allow' | 'block', input: unknown) {
  const { domain } = readDomain(input);
  const block = `||${domain}^`;
  const own = new Set([block, `${block}$important`, `@@${block}`, `@@${block}$important`]);
  const { user_rules: rules } = await lab.get<Row>('/control/filtering/status');
  const kept = ((rules ?? []) as string[]).filter((rule) => !own.has(rule.trim()));
  const added = `${side === 'allow' ? '@@' : ''}${block}$important`;
  await lab.post('/control/filtering/set_rules', { rules: [...kept, added] });
  lab.refresh('lists');
}

async function updatesOf(lab: Any): Promise<Draft<typeof update>[]> {
  const [{ version }, latest] = await Promise.all([
    statusOf(lab),
    lab.post<Row>('/control/version.json', { recheck_now: false }),
  ]);
  const available = String(latest.new_version ?? '');
  if (latest.disabled || !available || available === version) return [];
  return [
    {
      id: 'adguard',
      name: 'AdGuard Home',
      state: 'scheduled',
      type: 'appliance',
      installed: String(version).replace(/^v/, ''),
      available: available.replace(/^v/, ''),
      notesLink: latest.announcement_url || undefined,
      needs: ['outage'],
      undo: false,
      cannot: latest.can_autoupdate ? [] : ['updates'],
    },
  ];
}

export default definePlugin({
  id: 'adguard',
  name: 'AdGuard Home',
  what: 'Ad blocking and DNS queries',
  about:
    'Shows how many DNS queries are blocked, pauses protection, updates the block lists and allows single domains.',
  group: 'Network',
  popular: 77,
  logo: 'adguard-home',
  provides: { adblock, update },
  finds: {
    images: ['adguard/adguardhome', 'ghcr.io/adguardteam/adguardhome'],
    charts: ['adguard-home', 'adguardhome'],
    port: 3000,
    ports: [80, 3000],
    probe: { path: '/login.html', contains: 'account_theme' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:3000' },
      user: { type: 'text', label: 'User name' },
      password: { type: 'secret', label: 'Password' },
    },
    basic: { user: '{user}', password: '{password}' },
    guide: {
      get: 'About the password',
      steps: [
        'Use the name and password of the AdGuard Home login page',
        'For an own account, add one under *users* in *AdGuardHome.yaml*',
      ],
      access: 'Everything in AdGuard Home',
      why: 'AdGuard Home has no accounts with fewer rights',
      wide: true,
      docs: 'https://github.com/AdguardTeam/AdGuardHome/wiki/Configuration',
    },
    test: async (lab) => {
      const status = await statusOf(lab);
      return { name: 'AdGuard Home', version: String(status.version).replace(/^v/, '') };
    },
  },
  collect: {
    status: {
      every: '30s',
      gives: ['adblock'],
      run: async (lab) => {
        const [status, stats] = await Promise.all([statusOf(lab), statsOf(lab)]);
        const paused = !status.protection_enabled;
        const left = Number(status.protection_disabled_duration) || 0;
        const clients = (stats.top_clients as unknown[]).length;
        return {
          adblock: {
            id: 'adguard',
            name: lab.connection.name,
            logo: 'adguard-home',
            link: pageAt(lab, '/'),
            state: !status.running ? 'down' : paused ? 'stopped' : 'running',
            pausedUntil: paused && left ? Date.now() + left : undefined,
            clients: clients < 100 ? clients : undefined,
            ...(await rising(lab, bucketsOf(stats))),
          },
        };
      },
    },
    lists: {
      every: '30m',
      gives: ['adblock'],
      details: true,
      run: async (lab) => {
        const { filters } = await lab.get<Row>('/control/filtering/status');
        const active = ((filters ?? []) as Row[]).filter(({ enabled }) => enabled);
        const times = active.map(({ last_updated: at }) => timeOf(at) ?? 0);
        return {
          adblock: {
            id: 'adguard',
            listed: active.reduce((sum, { rules_count: count }) => sum + count, 0),
            listsAt: Math.max(0, ...times) || undefined,
          } as never,
        };
      },
    },
    updates: {
      every: '6h',
      gives: ['update'],
      run: async (lab) => ({ update: await updatesOf(lab) }),
    },
  },
  updates: {
    on: ['update'],
    install: async (lab, { update: wanted }) => {
      lab.step('Installing…');
      await lab.post('/control/update');
      for (let round = 0; round < 40; round++) {
        await lab.sleep('3s');
        const { version } = await lab.get<Row>('/control/status').catch(() => ({}) as Row);
        if (String(version).replace(/^v/, '') === wanted.available) return lab.refresh();
      }
      throw new Error('AdGuard Home did not start with the new version');
    },
  },
  actions: {
    pause: {
      on: 'adblock',
      run: async (lab, { input }) => {
        await lab.post('/control/protection', { enabled: false, ...(input.time ? { duration: input.time } : {}) });
        lab.refresh('status');
      },
    },
    resume: {
      on: 'adblock',
      run: async (lab) => {
        await lab.post('/control/protection', { enabled: true });
        lab.refresh('status');
      },
    },
    refresh: {
      on: 'adblock',
      timeout: '5m',
      run: async (lab) => {
        const { updated } = await lab.post<Row>('/control/filtering/refresh', { whitelist: false }, { timeout: '30s' });
        lab.note(updated ? `${updated} ${updated === 1 ? 'list' : 'lists'} changed` : 'No changes');
        lab.refresh('lists');
      },
    },
    allowDomain: { on: 'adblock', run: (lab, { input }) => setRule(lab, 'allow', input.domain) },
    blockDomain: { on: 'adblock', run: (lab, { input }) => setRule(lab, 'block', input.domain) },
  },
  questions: {
    domains: topDomains(async (lab) => {
      const { top_blocked_domains: stopped, top_queried_domains: asked } = await statsOf(lab);
      const blocked = pairs(stopped);
      const known = new Set(blocked.map(([domain]) => domain));
      return [
        ...blocked.map(([domain, queries]) => ({ domain, queries, blocked: true })),
        ...pairs(asked).flatMap(([domain, queries]) => (known.has(domain) ? [] : { domain, queries, blocked: false })),
      ];
    }),
    clients: topClients(async (lab) => {
      const [stats, { clients }] = await Promise.all([statsOf(lab), lab.get<Row>('/control/clients')]);
      const names = new Map(
        ((clients ?? []) as Row[]).flatMap(({ name, ids }) => (ids as string[]).map((id) => [id, name] as const)),
      );
      return pairs(stats.top_clients).map(([ip, queries]) => ({ name: names.get(ip) ?? ip, ip, queries }));
    }),
    why: whyBlocked(async (lab, domain) => {
      const [found, { filters }] = await Promise.all([
        lab.get<Row>('/control/filtering/check_host', { query: { name: domain } }),
        lab.get<Row>('/control/filtering/status'),
      ]);
      const [rule] = (found.rules ?? []) as Row[];
      const reason = String(found.reason);
      const own = rule?.filter_list_id === 0;
      return {
        blocked: reason.startsWith('Filtered') && reason !== 'FilteredSafeSearch',
        reason:
          own && reason === 'FilteredBlackList' ? 'Blocked by a rule' : (reasons[reason] ?? 'Changed by a rewrite'),
        list: ((filters ?? []) as Row[]).find(({ id }) => id === rule?.filter_list_id)?.name,
        rule: rule?.text || found.service_name || undefined,
      };
    }),
  },
  history: {
    on: ['adblock'],
    read: async (lab, { field }) => {
      const stats = await statsOf(lab);
      return pastOf(bucketsOf(stats), field, stats.time_units === 'days' ? DAY : HOUR);
    },
  },
});
