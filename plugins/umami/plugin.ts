import { address, type Draft, definePlugin, HostError, type LabOf, secret, site, text } from '@labstead/sdk';

const fields = {
  address: address({ optional: false, label: 'Address', example: 'http://192.0.2.10:3000' }),
  user: text({ optional: false, label: 'User' }),
  password: secret({ optional: false, label: 'Password' }),
};
type UmamiLab = LabOf<typeof fields, Record<never, never>>;
interface Login {
  token?: string;
  requiresTwoFactor?: boolean;
}
interface Website {
  id: string;
  name: string;
  domain?: string | null;
}
type Counted = number | { value: number };
interface Stats {
  pageviews?: Counted;
  visitors?: Counted;
}
interface Ranked {
  x: string | null;
  y: number;
}

const PAGE = 100;
const MOST = 200;
const AT_ONCE = 4;
const COUNTRIES = 50;
const PAGES = 10;
const refused = new Set(['login', 'denied', 'input']);
let pathWord: 'path' | 'url' = 'path';

async function signIn(lab: UmamiLab) {
  const answer = await lab
    .post<Login>('/api/auth/login', { username: lab.config.user, password: lab.secret('password') })
    .catch((error: unknown) => {
      if (error instanceof HostError && refused.has(error.code))
        throw new HostError('login', 'The user or the password is wrong');
      throw error;
    });
  if (answer?.requiresTwoFactor)
    throw new HostError('login', 'This user signs in with two factors. Add a user without it that may only look');
  if (!answer?.token) throw new Error('There is no Umami at this address');
  return { headers: { Authorization: `Bearer ${answer.token}` }, ttl: '12h' };
}

async function readWebsites(lab: UmamiLab): Promise<Website[]> {
  const all: Website[] = [];
  for (let page = 1; all.length < MOST; page++) {
    const { data, count = 0 } = await lab.get<{ data?: Website[]; count?: number }>('/api/websites', {
      query: { includeTeams: 'true', page, pageSize: PAGE },
    });
    if (!Array.isArray(data)) throw new Error('There is no Umami at this address');
    all.push(...data);
    if (data.length < PAGE || all.length >= count) break;
  }
  return all;
}

async function inTurn<T, R>(list: T[], work: (one: T) => Promise<R>): Promise<R[]> {
  const found: R[] = Array(list.length);
  let next = 0;
  const run = async () => {
    for (let index = next++; index < list.length; index = next++) found[index] = await work(list[index]!);
  };
  await Promise.all(Array.from({ length: AT_ONCE }, run));
  return found;
}

const countOf = (counted: Counted | undefined) => (typeof counted === 'object' ? counted.value : counted);
const hostOf = (domain: string | null | undefined) =>
  domain
    ?.replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .toLowerCase();

async function readPages(lab: UmamiLab, path: string, range: Record<string, number>): Promise<Ranked[]> {
  const ask = (type: string) => lab.get<Ranked[]>(`${path}/metrics`, { query: { ...range, type, limit: PAGES } });
  const word = pathWord;
  return ask(word).catch((error: unknown) => {
    if (!(error instanceof HostError) || error.code !== 'input' || word === 'url') throw error;
    pathWord = 'url';
    return ask('url');
  });
}

async function readSite(lab: UmamiLab, { id, name, domain }: Website): Promise<Draft<typeof site>> {
  const now = Date.now();
  const range = { startAt: new Date(now).setUTCHours(0, 0, 0, 0), endAt: now };
  const path = `/api/websites/${id}`;
  const [stats, countries, pages] = await Promise.all([
    lab.get<Stats>(`${path}/stats`, { query: range }),
    lab.get<Ranked[]>(`${path}/metrics`, { query: { ...range, type: 'country', limit: COUNTRIES } }),
    readPages(lab, path, range),
  ]);
  const host = hostOf(domain);
  return {
    id,
    name,
    hosts: host ? [host] : undefined,
    link: new URL(`websites/${id}`, `${lab.config.address.replace(/\/+$/, '')}/`).href,
    visitors: countOf(stats.visitors),
    views: countOf(stats.pageviews),
    countries: countries.flatMap(({ x, y }) => (x && /^[A-Z]{2}$/.test(x) ? [{ code: x, visitors: y }] : [])),
    pages: pages.flatMap(({ x, y }) => (x ? [{ path: x, views: y }] : [])),
  };
}

export default definePlugin({
  id: 'umami',
  name: 'Umami',
  what: 'Visitors of websites',
  about: 'Shows how many people visit each website today, who is there now, and the most viewed pages.',
  group: 'Metrics',
  popular: 40,
  logo: 'umami',
  provides: { site },
  rank: { site: 20 },
  finds: {
    images: ['umami-software/umami', 'umamisoftware/umami'],
    charts: ['umami'],
    port: 3000,
    probe: { path: '/login', contains: 'Umami' },
  },
  connect: {
    fields,
    session: signIn,
    guide: {
      get: 'Create user',
      steps: [
        'Open *Users* as administrator and select *Create user* with *View only*',
        'Create a team, and add this user under *Members* with *View only*',
        'Move the websites to this team, then enter the user and password',
      ],
      access: 'Read only',
      docs: 'https://umami.is/docs/api/authentication',
    },
    test: async (lab) => {
      const { length } = await readWebsites(lab);
      return { name: 'Umami', about: `${length} ${length === 1 ? 'website' : 'websites'}` };
    },
  },
  collect: {
    sites: {
      every: '5m',
      gives: ['site'],
      run: async (lab) => ({ site: await inTurn(await readWebsites(lab), (one) => readSite(lab, one)) }),
    },
    online: {
      every: '1m',
      gives: ['site'],
      details: true,
      run: async (lab) => ({
        site: await inTurn(await readWebsites(lab), async ({ id, name }) => {
          const { visitors, x } = await lab.get<{ visitors?: number; x?: number }>(`/api/websites/${id}/active`);
          return { id, name, online: visitors ?? x };
        }),
      }),
    },
  },
});
