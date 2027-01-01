import { adblock, definePlugin, HostError, HttpError } from '@labstead/sdk';
import type { Any, Row } from '../_arr/api.ts';
import { timeOf } from '../_arr/api.ts';
import { readDomain } from '../_dns/domain.ts';
import { MOST, topClients, topDomains, whyBlocked } from '../_dns/questions.ts';
import { type Bucket, pastOf, rising } from '../_dns/rising.ts';

const API = 'https://api.nextdns.io';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const LONGEST = 30 * DAY;
const UNKNOWN = '__UNIDENTIFIED__';
const refusals: Record<string, string> = {
  listLimitExceeded: 'The list of this profile is full',
  insufficientRole: 'This account may not change the profile',
};

const headers = (lab: Any) => ({ 'X-Api-Key': lab.secret('key') });
async function read(lab: Any, path: string, query: Row = {}): Promise<Row> {
  return lab.get<Row>(`${API}/profiles${path}`, { query, headers: headers(lab) }).catch((error: unknown) => {
    throw error instanceof HttpError && error.text.includes('authRequired') ? new HostError('login') : error;
  });
}

let found: { id: string; role: string } | undefined;
async function accessOf(lab: Any): Promise<{ id: string; role: string }> {
  if (found) return found;
  const wanted = String(lab.config.profile ?? '').trim();
  const { data } = await read(lab, '');
  const profiles = data as Row[];
  const profile = wanted ? profiles.find(({ id, name }) => id === wanted || name === wanted) : profiles[0];
  if (!profile) throw new Error(wanted ? 'This account has no such profile' : 'This account has no profile');
  return (found = { id: encodeURIComponent(profile.id), role: String(profile.role) });
}
const profileOf = async (lab: Any) => (await accessOf(lab)).id;

async function bucketsOf(lab: Any, from = Date.now() - DAY): Promise<Bucket[]> {
  const start = Math.floor(Math.max(from, Date.now() - LONGEST) / HOUR) * HOUR;
  const { data, meta } = await read(lab, `/${await profileOf(lab)}/analytics/status;series`, {
    from: new Date(start).toISOString(),
    interval: '1h',
    alignment: 'clock',
    partials: 'end',
  });
  return (meta.series.times as string[]).map((time, index) => {
    const sum = (rows: Row[]) => rows.reduce((total, { queries }) => total + (queries[index] ?? 0), 0);
    return {
      time: timeOf(time) ?? 0,
      queries: sum(data),
      blocked: sum((data as Row[]).filter(({ status }) => status === 'blocked')),
    };
  });
}

async function setRule(lab: Any, side: 'allowlist' | 'denylist', input: unknown) {
  const { domain } = readDomain(input);
  const profile = await profileOf(lab);
  const other = side === 'allowlist' ? 'denylist' : 'allowlist';
  const at = (list: string, id = '') => `${API}/profiles/${profile}/${list}${id ? `/${id}` : ''}`;
  await lab.delete(at(other, domain), { headers: headers(lab), ok: [404] });
  const answer = await lab.post<Row>(at(side), { id: domain, active: true }, { headers: headers(lab) });
  const code = answer?.errors?.[0]?.code;
  if (code === 'duplicate') await lab.patch(at(side, domain), { active: true }, { headers: headers(lab) });
  else if (code) throw new Error(refusals[code] ?? 'NextDNS refuses this domain');
}

export default definePlugin({
  id: 'nextdns',
  name: 'NextDNS',
  what: 'Ad blocking and DNS queries',
  about: 'Shows how many DNS queries of a NextDNS profile are blocked, and allows or blocks single domains.',
  group: 'Network',
  popular: 20,
  logo: 'nextdns',
  provides: { adblock },
  reach: ['api.nextdns.io'],
  connect: {
    via: 'none',
    fields: {
      key: { type: 'secret', label: 'API key' },
      profile: {
        type: 'text',
        label: 'Profile',
        optional: true,
        example: 'abc123',
        what: 'ID or name. The first profile when left out',
      },
    },
    guide: {
      get: 'Find API key',
      steps: ['Open the *Account* page of NextDNS', 'Copy the key at the bottom, under *API*'],
      access: 'Everything in the account',
      why: 'NextDNS has one key for everything',
      wide: true,
      open: { label: 'Open account', url: 'https://my.nextdns.io/account' },
      docs: 'https://docs.nextdns.io/api-reference/quickstart',
    },
    test: async (lab) => {
      const { id, role } = await accessOf(lab);
      const { data } = await read(lab, `/${id}`);
      return {
        name: 'NextDNS',
        about: data.name || undefined,
        same: String(data.id),
        cannot: role === 'viewer' ? ['allowDomain', 'blockDomain'] : [],
      };
    },
  },
  collect: {
    status: {
      every: '2m',
      run: async (lab) => {
        const profile = await profileOf(lab);
        const [buckets, devices] = await Promise.all([
          bucketsOf(lab),
          read(lab, `/${profile}/analytics/devices`, { from: '-1d', limit: 1000 }),
        ]);
        return {
          adblock: {
            id: profile,
            name: lab.connection.name,
            logo: 'nextdns',
            link: `https://my.nextdns.io/${profile}/analytics`,
            state: 'running',
            clients: (devices.data as Row[]).filter(({ id }) => id !== UNKNOWN).length || undefined,
            ...(await rising(lab, buckets)),
          },
        };
      },
    },
  },
  actions: {
    allowDomain: { on: 'adblock', run: (lab, { input }) => setRule(lab, 'allowlist', input.domain) },
    blockDomain: { on: 'adblock', run: (lab, { input }) => setRule(lab, 'denylist', input.domain) },
  },
  questions: {
    domains: topDomains(async (lab) => {
      const path = `/${await profileOf(lab)}/analytics/domains`;
      const ask = async (status: string) =>
        ((await read(lab, path, { from: '-1d', status, limit: MOST })).data as Row[]).map(({ domain, queries }) => ({
          domain,
          queries,
          blocked: status === 'blocked',
        }));
      return (await Promise.all([ask('blocked'), ask('default,allowed')])).flat();
    }),
    clients: topClients(async (lab) => {
      const query = { from: '-1d', limit: MOST };
      const { data } = await read(lab, `/${await profileOf(lab)}/analytics/devices`, query);
      return (data as Row[]).map(({ id, name, localIp, queries }) => ({
        name: id === UNKNOWN ? 'Other devices' : (name ?? id),
        ip: localIp,
        queries,
      }));
    }),
    why: whyBlocked(async (lab, domain) => {
      const profile = await profileOf(lab);
      const [{ data }, logs] = await Promise.all([
        read(lab, `/${profile}`),
        read(lab, `/${profile}/logs`, { search: domain, limit: 100 }),
      ]);
      const rule = (list: Row[]) =>
        list.find(({ id, active }) => active && (domain === id || domain.endsWith(`.${id}`)))?.id;
      const allowed = rule(data.allowlist ?? []);
      if (allowed) return { blocked: false, reason: 'Allowed by a rule', rule: allowed };
      const denied = rule(data.denylist ?? []);
      if (denied) return { blocked: true, reason: 'Blocked by a rule', rule: denied };
      const last = (logs.data as Row[]).find((entry) => entry.domain === domain);
      if (!last) return { blocked: false, reason: 'No rule and no query in the log' };
      if (last.status !== 'blocked') return { blocked: false, reason: 'Not on a list' };
      const names = (last.reasons as Row[]).map(({ name }) => name).join(', ');
      return { blocked: true, reason: 'On a block list', list: names || undefined, rule: last.matched };
    }),
  },
  history: {
    on: ['adblock'],
    read: async (lab, { field, from }) => pastOf(await bucketsOf(lab, from), field, HOUR),
  },
});
