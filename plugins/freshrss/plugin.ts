import { type Draft, definePlugin, HostError, HttpError, job, stat } from '@labstead/sdk';
import { type Any, pageAt, type Row, sumOf } from '../_media/api.ts';

const API = '/api/greader.php';
const RAN = 'ran';
const MOST_FEEDS = 1000;
const ONLY_COMMIT = -1;
const feedsPage = '/i/?c=subscription';

async function signIn(lab: Any) {
  const form = { Email: String(lab.config.user), Passwd: lab.secret('password') };
  const answer = await lab.post<string>(`${API}/accounts/ClientLogin`, undefined, { form }).catch((error: unknown) => {
    if (!(error instanceof HttpError)) throw error;
    if (error.status === 503) throw new HostError('denied', 'API access is off in FreshRSS');
    if (error.status === 400 || error.status === 401)
      throw new HostError('login', 'The user name or the API password is wrong');
    throw error;
  });
  const token = /^Auth=(.+)$/m.exec(String(answer))?.[1];
  if (!token) throw new HostError('answer', 'There is no FreshRSS at this address');
  return token;
}

const actualize = (lab: Any, query: Row) =>
  lab.get<string>('/i/', {
    query: {
      c: 'feed',
      a: 'actualize',
      ajax: 1,
      user: String(lab.config.user),
      token: lab.secret('refresh'),
      ...query,
    },
    timeout: '10m',
  });

let isAllowed: boolean | undefined;
async function canRefresh(lab: Any) {
  isAllowed ??= await actualize(lab, { id: ONLY_COMMIT }).then(
    () => true,
    (error: unknown) => {
      if (error instanceof HostError && error.code === 'input') return false;
      if (error instanceof HttpError && error.status === 403)
        throw new HostError('login', 'The refresh token is wrong');
      throw error;
    },
  );
  return isAllowed;
}

async function collectCounts(lab: Any): Promise<Draft<typeof stat>[]> {
  const query = { output: 'json' };
  const { unreadcounts } = await lab.get<{ unreadcounts: Row[] }>(`${API}/reader/api/0/unread-count`, { query });
  const feeds = unreadcounts.filter(({ id }) => String(id).startsWith('feed/'));
  const unread = sumOf(feeds.map(({ count }) => Number(count)));
  return [
    { id: 'unread', name: 'Unread', value: unread, unit: 'articles', order: 1, link: pageAt(lab, '/i/') },
    { id: 'feeds', name: 'Feeds', value: feeds.length, unit: 'feeds', order: 2, link: pageAt(lab, feedsPage) },
  ];
}

async function collectJobs(lab: Any): Promise<Draft<typeof job>[]> {
  if (!(await canRefresh(lab))) return [];
  const ran = await lab.keep.get<{ at: number; took: number }>(RAN);
  return [
    {
      id: 'refresh',
      name: 'Refresh of feeds',
      state: ran ? 'succeeded' : 'scheduled',
      enabled: true,
      lastAt: ran?.at,
      took: ran?.took,
      link: pageAt(lab, feedsPage),
    },
  ];
}

export default definePlugin({
  id: 'freshrss',
  name: 'FreshRSS',
  what: 'Unread articles and feeds',
  about: 'Shows how many articles are unread and refreshes feeds. Never reads titles or articles.',
  group: 'Other',
  popular: 66,
  logo: 'freshrss',
  provides: { stat, job },
  finds: {
    images: ['freshrss/freshrss', 'ghcr.io/freshrss/freshrss', 'linuxserver/freshrss'],
    charts: ['freshrss'],
    port: 80,
    probe: { path: '/i/', contains: '· FreshRSS</title>' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8087' },
      user: { type: 'text', label: 'User name' },
      password: { type: 'secret', label: 'API password' },
      refresh: { type: 'secret', label: 'Refresh token', optional: true },
    },
    guide: {
      get: 'Set up API password',
      steps: [
        'Open *Profile* and check *Allow API access*',
        'Enter a password under *External access via API* and select *Submit*',
        'To refresh feeds from here, also copy the *Master authentication token*',
      ],
      access: 'Articles and feeds of this account',
      wide: true,
      why: 'FreshRSS has one API password for everything. Settings stay out of reach',
      open: { label: 'Open profile', path: '/i/?c=user&a=profile' },
      docs: 'https://freshrss.github.io/FreshRSS/en/users/06_Mobile_access.html',
    },
    session: async (lab) => ({ headers: { Authorization: `GoogleLogin auth=${await signIn(lab)}` }, ttl: '12h' }),
    test: async (lab) => {
      const user = await lab.get<Row>(`${API}/reader/api/0/user-info`, { query: { output: 'json' } });
      if (!user?.userId) throw new Error('There is no FreshRSS at this address');
      isAllowed = undefined;
      return { cannot: (await canRefresh(lab)) ? [] : ['run'] };
    },
  },
  collect: {
    counts: { every: '2m', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab) }) },
    jobs: { every: '1h', gives: ['job'], run: async (lab) => ({ job: await collectJobs(lab) }) },
  },
  actions: {
    run: {
      on: 'job',
      timeout: '10m',
      run: async (lab) => {
        lab.step('Refreshing feeds…');
        const at = Date.now();
        await actualize(lab, { maxFeeds: MOST_FEEDS });
        await lab.keep.set(RAN, { at, took: Date.now() - at });
        lab.refresh();
      },
    },
  },
});
