import { MOST } from '../../_dns/questions.ts';
import { type Any, type Api, belowPattern, HostError, type Row, SIZE, seconds } from './api.ts';

const PAUSED = 'pausedUntil';

async function ask(lab: Any, query: Row): Promise<Row> {
  const answer: Row = await lab.get('/admin/api.php', { query: { ...query, auth: lab.secret('password') } });
  if (Array.isArray(answer) && answer.length === 0) throw new HostError('login');
  if (!Array.isArray(answer) && answer.FTLnotrunning)
    throw new HostError('service', 'The DNS server of Pi-hole does not run');
  return answer;
}
const listOf = (side: 'allow' | 'deny', below: boolean) =>
  `${below ? 'regex_' : ''}${side === 'allow' ? 'white' : 'black'}`;

async function changeList(lab: Any, query: Row) {
  const { success, message } = await ask(lab, query);
  if (!success) throw new Error(`Pi-hole refuses this domain${message ? `: ${message}` : ''}`);
}

export const v5: Api = {
  cannot: ['refresh'],
  version: async (lab) => String((await ask(lab, { versions: '' })).core_current ?? '5').replace(/^v/, ''),
  status: async (lab) => {
    const answer = await ask(lab, { summaryRaw: '' });
    const stopped = answer.status === 'disabled';
    const until = stopped ? await lab.keep.get<number>(PAUSED) : undefined;
    return {
      state: answer.status === 'enabled' ? 'running' : stopped ? 'stopped' : 'down',
      pausedUntil: until && until > Date.now() ? until : undefined,
      clients: answer.unique_clients,
      listed: answer.domains_being_blocked,
      listsAt: seconds(answer.gravity_last_updated?.absolute),
    };
  },
  buckets: async (lab) => {
    const { domains_over_time: all, ads_over_time: ads } = await ask(lab, { overTimeData10mins: '' });
    return Object.entries(all as Record<string, number>).map(([time, queries]) => ({
      time: Math.floor((Number(time) * 1000) / SIZE) * SIZE,
      queries,
      blocked: ads[time] ?? 0,
    }));
  },
  devices: async () => [],
  issues: async () => [],
  domains: async (lab) => {
    const { top_queries: asked, top_ads: ads } = await ask(lab, { topItems: MOST });
    const rows = (list: Record<string, number>, blocked: boolean) =>
      Object.entries(list).map(([domain, queries]) => ({ domain, queries, blocked }));
    return [...rows(ads, true), ...rows(asked, false)];
  },
  clients: async (lab) => {
    const { top_sources: all } = await ask(lab, { topClients: MOST });
    return Object.entries(all as Record<string, number>).map(([key, queries]) => {
      const [name, ip] = key.includes('|') ? key.split('|') : [key, key];
      return { name: name!, ip, queries };
    });
  },
  why: async (lab, domain) => {
    const has = async (list: string) =>
      ((await ask(lab, { list })).data as Row[]).find((one) => one.enabled && one.domain === domain);
    if (await has('white')) return { blocked: false, reason: 'Allowed by a rule', rule: domain };
    if (await has('black')) return { blocked: true, reason: 'Blocked by a rule', rule: domain };
    const { top_ads: ads } = await ask(lab, { topItems: 1000 });
    return domain in ads
      ? { blocked: true, reason: 'On a block list' }
      : { blocked: false, reason: 'Not blocked in the last 24 hours' };
  },
  block: async (lab, on, time) => {
    await ask(lab, on ? { enable: '' } : { disable: time ? Math.round(time / 1000) : '' });
    if (!on && time) await lab.keep.set(PAUSED, Date.now() + time);
    else await lab.keep.delete(PAUSED);
  },
  rule: async (lab, side, domain, below) => {
    const text = below ? belowPattern(domain) : domain;
    await changeList(lab, { list: listOf(side === 'allow' ? 'deny' : 'allow', below), sub: text });
    await changeList(lab, { list: listOf(side, below), add: text });
  },
};
