import { address, type Draft, definePlugin, HostError, type LabOf, secret, site, text } from '@labstead/sdk';

const fields = {
  address: address({ optional: false, label: 'Address', example: 'https://plausible.example.com' }),
  sites: text({ optional: false, label: 'Websites', example: 'example.com, blog.example.com' }),
  key: secret({ optional: false, label: 'API key' }),
};
type PlausibleLab = LabOf<typeof fields, Record<never, never>>;
interface Row {
  metrics: number[];
  dimensions: string[];
}
interface Query {
  metrics: string[];
  dimensions?: string[];
  limit?: number;
}

const COUNTRIES = 50;
const PAGES = 10;
const MOST = 50;

const namesOf = ({ config }: PlausibleLab) =>
  [
    ...new Set(
      config.sites
        .split(/[\s,;]+/)
        .map((one) =>
          one
            .replace(/^https?:\/\//, '')
            .replace(/\/+$/, '')
            .toLowerCase(),
        )
        .filter(Boolean),
    ),
  ].slice(0, MOST);

async function ask(lab: PlausibleLab, name: string, { limit, ...query }: Query): Promise<Row[]> {
  const answer = await lab.post<{ results?: Row[] } | string>('/api/v2/query', {
    ...query,
    site_id: name,
    date_range: 'day',
    ...(limit ? { pagination: { limit } } : {}),
  });
  if (typeof answer === 'string' || !Array.isArray(answer?.results))
    throw new Error('There is no Plausible at this address');
  return answer.results;
}

async function readSite(lab: PlausibleLab, name: string): Promise<Draft<typeof site>> {
  const [[total], countries, pages] = await Promise.all([
    ask(lab, name, { metrics: ['visitors', 'pageviews'] }),
    ask(lab, name, { metrics: ['visitors'], dimensions: ['visit:country'], limit: COUNTRIES }),
    ask(lab, name, { metrics: ['pageviews'], dimensions: ['event:page'], limit: PAGES }),
  ]);
  return {
    id: name,
    name,
    hosts: [name.replace(/\/.*$/, '')],
    link: new URL(encodeURIComponent(name), `${lab.config.address.replace(/\/+$/, '')}/`).href,
    visitors: total?.metrics[0] ?? 0,
    views: total?.metrics[1] ?? 0,
    countries: countries.flatMap(({ dimensions: [code = ''], metrics: [visitors = 0] }) =>
      /^[A-Z]{2}$/.test(code) ? [{ code, visitors }] : [],
    ),
    pages: pages.flatMap(({ dimensions: [path], metrics: [views = 0] }) => (path ? [{ path, views }] : [])),
  };
}

async function eachSite<T>(lab: PlausibleLab, work: (name: string) => Promise<T>): Promise<T[]> {
  const found: T[] = [];
  for (const name of namesOf(lab)) found.push(await work(name));
  return found;
}

async function test(lab: PlausibleLab) {
  const names = namesOf(lab);
  if (!names.length) throw new HostError('input', 'Enter the domain of at least one website');
  for (const name of names)
    await ask(lab, name, { metrics: ['visitors'] }).catch((error: unknown) => {
      if (!(error instanceof HostError)) throw error;
      if (error.code === 'login') throw new HostError('login', `The key is wrong, or may not see ${name}`);
      if (error.code === 'missing') throw new Error('There is no Plausible here, or its version is older than 3.0');
      throw error;
    });
  return { name: 'Plausible', about: `${names.length} ${names.length === 1 ? 'website' : 'websites'}` };
}

export default definePlugin({
  id: 'plausible',
  name: 'Plausible',
  what: 'Visitors of websites',
  about: 'Shows how many people visit each website today, who is there now, and the most viewed pages.',
  group: 'Metrics',
  popular: 21,
  logo: 'plausible',
  provides: { site },
  rank: { site: 20 },
  finds: {
    images: ['plausible/community-edition', 'plausible/analytics'],
    charts: ['plausible', 'plausible-analytics'],
    port: 8000,
    probe: { path: '/api/v1/stats/realtime/visitors', status: [401], contains: 'Plausible API key' },
  },
  connect: {
    fields,
    headers: { Authorization: 'Bearer {key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Open the settings of the account, then *API keys*',
        'Select *New API Key* and choose *Stats API*',
        'Copy the key and select *Create API Key*',
        'Enter the domains of the websites, as Plausible shows them',
      ],
      access: 'Read only',
      open: { label: 'Open API keys', path: '/settings/api-keys' },
      docs: 'https://plausible.io/docs/stats-api',
    },
    test,
  },
  collect: {
    sites: {
      every: '10m',
      gives: ['site'],
      run: async (lab) => ({ site: await eachSite(lab, (name) => readSite(lab, name)) }),
    },
    online: {
      every: '3m',
      gives: ['site'],
      details: true,
      run: async (lab) => ({
        site: await eachSite(lab, async (name) => ({
          id: name,
          name,
          online: Number(await lab.get('/api/v1/stats/realtime/visitors', { query: { site_id: name } })) || 0,
        })),
      }),
    },
  },
});
