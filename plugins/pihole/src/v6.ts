import { MOST } from '../../_dns/questions.ts';
import { type Any, type Api, belowPattern, HostError, type Row, SIZE, seconds } from './api.ts';
import { devicesOf } from './devices.ts';

const DAY = 86_400_000;
const WEEK = 7 * DAY;
const KNOWN = 200;
const ours = new Set(['LOAD', 'SHMEM', 'DISK', 'DISK_MESSAGE', 'DISK_MESSAGE_EXTENDED']);

export async function openSession(lab: Any): Promise<{ headers?: Record<string, string> }> {
  const now = await lab.fetch('/api/auth', { ok: [401] });
  const known = (await now.json<Row>().catch(() => undefined))?.session;
  if (!known || known.valid) return {};
  const answer = await lab.fetch('/api/auth', { method: 'POST', json: { password: lab.secret('password') } });
  const { session, error } = await answer.json<Row>();
  if (answer.status === 429) throw new HostError('limit', 'All sessions of Pi-hole are in use. Try again in a while');
  if (known.totp && !session?.valid)
    throw new HostError('login', 'Pi-hole has two-factor login, so it needs an app password');
  if (!session?.valid)
    throw new HostError('login', error?.key === 'bad_request' ? 'Enter the app password' : undefined);
  return { headers: { 'X-FTL-SID': session.sid } };
}

const listName = ({ comment, address }: Row) =>
  comment && !String(comment).startsWith('Migrated from') ? String(comment) : String(address);

async function removeRule(lab: Any, side: 'allow' | 'deny', kind: string, domain: string) {
  await lab.delete(`/api/domains/${side}/${kind}/${encodeURIComponent(domain)}`, { ok: [404] });
}

export const v6: Api = {
  cannot: [],
  version: async (lab) => {
    const { version } = await lab.get<Row>('/api/info/version');
    return String(version?.core?.local?.version ?? '').replace(/^v/, '');
  },
  status: async (lab) => {
    const [{ blocking, timer }, { clients, gravity }] = await Promise.all([
      lab.get<Row>('/api/dns/blocking'),
      lab.get<Row>('/api/stats/summary'),
    ]);
    return {
      state: blocking === 'enabled' ? 'running' : blocking === 'disabled' ? 'stopped' : 'down',
      pausedUntil: blocking === 'disabled' && timer ? Date.now() + Number(timer) * 1000 : undefined,
      clients: clients?.active,
      listed: gravity?.domains_being_blocked >= 0 ? gravity.domains_being_blocked : undefined,
      listsAt: seconds(gravity?.last_update),
    };
  },
  buckets: async (lab, from) => {
    const now = Date.now();
    const query = { from: Math.floor(Math.max(from ?? 0, now - WEEK) / 1000), until: Math.ceil(now / 1000) };
    const { history } =
      from !== undefined && from < now - DAY
        ? await lab.get<Row>('/api/history/database', { query })
        : await lab.get<Row>('/api/history');
    return (history as Row[]).map(({ timestamp, total, blocked }) => ({
      time: Math.floor((timestamp * 1000) / SIZE) * SIZE,
      queries: total,
      blocked,
    }));
  },
  devices: async (lab) => {
    const query = { max_devices: KNOWN, max_addresses: 8 };
    return devicesOf((await lab.get<Row>('/api/network/devices', { query })).devices);
  },
  issues: async (lab) => {
    const { messages } = await lab.get<Row>('/api/info/messages');
    return (messages as Row[])
      .filter(({ type }) => !ours.has(type))
      .map(({ id, timestamp, type, plain }) => ({
        id: String(id),
        name:
          type === 'LIST' || type === 'INACCESSIBLE_ADLIST' ? 'Block list not available' : 'Pi-hole reports a problem',
        why: String(plain).slice(0, 300),
        level: 'look',
        since: seconds(timestamp) ?? Date.now(),
        cannot: ['mute', 'unmute'],
      }));
  },
  domains: async (lab) => {
    const read = (blocked: boolean) =>
      lab
        .get<Row>('/api/stats/top_domains', { query: { blocked, count: MOST } })
        .then(({ domains }) => (domains as Row[]).map(({ domain, count }) => ({ domain, queries: count, blocked })));
    return (await Promise.all([read(true), read(false)])).flat();
  },
  clients: async (lab) => {
    const read = (blocked: boolean) =>
      lab
        .get<Row>('/api/stats/top_clients', { query: { blocked, count: MOST } })
        .then(({ clients }) => clients as Row[]);
    const [all, stopped] = await Promise.all([read(false), read(true)]);
    const blocked = new Map(stopped.map(({ ip, count }) => [ip, count]));
    return all.map(({ name, ip, count }) => ({
      name: name || ip,
      ip,
      queries: count,
      blocked: blocked.get(ip) ?? (stopped.length < MOST ? 0 : undefined),
    }));
  },
  why: async (lab, domain) => {
    const { search } = await lab.get<Row>(`/api/search/${encodeURIComponent(domain)}`);
    const rules = (search.domains as Row[]).filter(({ enabled }) => enabled);
    const lists = (search.gravity as Row[]).filter(({ enabled }) => enabled);
    const rule = (side: string, kind?: string) =>
      rules.find((one) => one.type === side && (!kind || one.kind === kind));
    const allowed = rule('allow');
    if (allowed) return { blocked: false, reason: 'Allowed by a rule', rule: allowed.domain };
    const allowing = lists.find(({ type }) => type === 'allow');
    if (allowing) return { blocked: false, reason: 'On an allow list', list: listName(allowing) };
    const denied = rule('deny', 'exact');
    if (denied) return { blocked: true, reason: 'Blocked by a rule', rule: denied.domain };
    const blocking = lists.find(({ type }) => type === 'block');
    if (blocking) return { blocked: true, reason: 'On a block list', list: listName(blocking) };
    const pattern = rule('deny');
    if (pattern) return { blocked: true, reason: 'Blocked by a rule', rule: pattern.domain };
    const { queries } = await lab.get<Row>('/api/queries', { query: { domain, length: 1 } });
    const { status = '', cname } = (queries as Row[])[0] ?? {};
    if (String(status).endsWith('_CNAME'))
      return { blocked: true, reason: 'Leads to a blocked domain', rule: cname ?? undefined };
    if (String(status).startsWith('EXTERNAL_BLOCKED'))
      return { blocked: true, reason: 'Blocked by the upstream server' };
    return { blocked: false, reason: 'Not on a list' };
  },
  block: async (lab, on, time) => {
    await lab.post('/api/dns/blocking', { blocking: on, timer: time ? Math.round(time / 1000) : null });
  },
  rule: async (lab, side, domain, below) => {
    const kind = below ? 'regex' : 'exact';
    const text = below ? belowPattern(domain) : domain;
    await removeRule(lab, side === 'allow' ? 'deny' : 'allow', kind, text);
    const { processed } = await lab.put<Row>(`/api/domains/${side}/${kind}/${encodeURIComponent(text)}`, {
      enabled: true,
    });
    const [refused] = (processed?.errors as Row[]) ?? [];
    if (refused) throw new Error(`Pi-hole refuses this domain: ${refused.error}`);
  },
};
