import { address, type Draft, definePlugin, HostError, internet, issue, type LabOf, secret } from '@labstead/sdk';

const fields = {
  address: address({ optional: false, label: 'Address', example: 'http://192.0.2.10:8080' }),
  token: secret({ optional: false, label: 'API token' }),
};
type SpeedLab = LabOf<typeof fields, Record<never, never>>;
interface Result {
  id: number;
  status: string;
  ping: number | null;
  download: number | null;
  upload: number | null;
  data?: { isp?: string; interface?: { externalIp?: string }; message?: string } | null;
  created_at: string;
}
interface One {
  data?: Result;
}
interface Many {
  data: Result[];
}

const API = '/api/v1';
const PAGE = 200;
const MOST_PAGES = 30;
const TRIES = 80;
const ended = new Set(['completed', 'failed', 'skipped']);
const measured: Record<string, (result: Result) => number | null> = {
  testDownload: ({ download }) => download,
  testUpload: ({ upload }) => upload,
  latency: ({ ping }) => ping,
};

const timeOf = ({ created_at: text }: Result) => Date.parse(`${text.replace(' ', 'T').replace(/Z$/, '')}Z`);
const listOf = async (lab: SpeedLab, page: number, size: number, status: string): Promise<Result[]> => {
  const answer = await lab.get<Many>(`${API}/results`, {
    query: { 'page[size]': size, 'page[number]': page, 'filter[status]': status, sort: '-created_at' },
  });
  if (!Array.isArray(answer?.data)) throw new Error('There is no Speedtest Tracker at this address');
  return answer.data;
};

async function mayRun(lab: SpeedLab): Promise<boolean> {
  const answer = await lab.fetch(`${API}/speedtests/run`, { method: 'POST', query: { server_id: 'none' } });
  return answer.status !== 403;
}

async function collect(lab: SpeedLab) {
  const [[good], [bad]] = await Promise.all([listOf(lab, 1, 1, 'completed'), listOf(lab, 1, 1, 'failed')]);
  const link = lab.config.address;
  const connection: Draft<typeof internet> = {
    id: 'internet',
    name: 'Internet',
    state: 'online',
    link,
    latency: good?.ping ?? undefined,
    provider: good?.data?.isp,
    publicIp: good?.data?.interface?.externalIp,
    testedAt: good && timeOf(good),
    testDownload: good?.download ?? undefined,
    testUpload: good?.upload ?? undefined,
  };
  const isBroken = bad && (!good || timeOf(bad) > timeOf(good));
  const failure: Draft<typeof issue>[] = isBroken
    ? [
        {
          id: 'failed',
          name: 'Speed test failed',
          level: 'look',
          why: bad.data?.message?.slice(0, 200),
          since: timeOf(bad),
          link,
        },
      ]
    : [];
  return { internet: connection, issue: failure };
}

async function run(lab: SpeedLab): Promise<void> {
  const { data } = await lab.post<One>(`${API}/speedtests/run`).catch((error: unknown) => {
    if (error instanceof HostError && error.code === 'denied') throw new Error('This token may not run speed tests');
    throw error;
  });
  if (!data) throw new Error('Speedtest Tracker did not start a test');
  for (let tries = 0; tries < TRIES; tries++) {
    const { data: now = data } = await lab.get<One>(`${API}/results/${data.id}`);
    if (ended.has(now.status)) {
      lab.refresh('results');
      if (now.status === 'failed') throw new Error(now.data?.message ?? 'The speed test failed');
      if (now.status === 'skipped') throw new Error('Speedtest Tracker skipped the test');
      return;
    }
    lab.step(now.status === 'running' ? 'Testing…' : 'Waiting for the test');
    await lab.sleep('3s');
  }
  throw new Error('The speed test did not end');
}

export default definePlugin({
  id: 'speedtest-tracker',
  name: 'Speedtest Tracker',
  what: 'Speed of the internet connection',
  about: 'Shows the newest speed test with all older results, and runs a new one.',
  group: 'Network',
  popular: 66,
  logo: 'speedtest-tracker',
  provides: { internet, issue },
  finds: {
    images: ['linuxserver/speedtest-tracker', 'alexjustesen/speedtest-tracker'],
    charts: ['speedtest-tracker'],
    port: 80,
    probe: { path: '/api/healthcheck', contains: 'Speedtest Tracker' },
  },
  connect: {
    fields,
    headers: { Authorization: 'Bearer {token}', Accept: 'application/json' },
    guide: {
      get: 'Create API token',
      steps: [
        'Open *API Tokens* and select *Create API token*',
        'Choose *API: Read results*, and *API: Run speedtest* to start tests here',
        'Copy the token. It is only shown once',
      ],
      access: 'Read results and run tests',
      open: { label: 'Open API tokens', path: '/admin/api-tokens' },
      docs: 'https://docs.speedtest-tracker.dev/api',
    },
    test: async (lab) => {
      await listOf(lab, 1, 1, 'completed').catch((error: unknown) => {
        if (error instanceof HostError && error.code === 'missing')
          throw new Error('There is no Speedtest Tracker here, or its version has no API for results');
        throw error;
      });
      return { name: 'Speedtest Tracker', cannot: (await mayRun(lab)) ? [] : ['test'] };
    },
  },
  collect: { results: { every: '5m', gives: ['internet', 'issue'], run: collect } },
  actions: { test: { on: 'internet', timeout: '5m', run } },
  history: {
    on: ['internet'],
    read: async (lab, { field, from, to }) => {
      const read = measured[field];
      const points: [number, number][] = [];
      if (!read) return points;
      for (let page = 1; page <= MOST_PAGES; page++) {
        const list = await listOf(lab, page, PAGE, 'completed');
        for (const result of list) {
          const time = timeOf(result);
          const value = read(result);
          if (value !== null && time >= from && time <= to) points.push([time, value]);
        }
        if (list.length < PAGE || timeOf(list.at(-1)!) < from) break;
      }
      return points.reverse();
    },
  },
});
