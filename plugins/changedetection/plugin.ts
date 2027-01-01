import { type Draft, definePlugin, flag, HostError, issue, job, stat, todo } from '@labstead/sdk';
import { openSince } from '../_daily/issues.ts';
import { type Any, many, pageAt, type Row } from '../_media/api.ts';

const API = '/api/v1';
const ALL = 'all';
const MOST_TITLES = 200;
const PROBLEM_LENGTH = 120;

type Watch = Row & { id: string };

const readWatches = async (lab: Any): Promise<Watch[]> =>
  Object.entries(await lab.get<Record<string, Row>>(`${API}/watch`)).map(([id, watch]) => ({ ...watch, id }));

const isChanged = ({ last_changed: at, viewed }: Watch) => at > 0 && !viewed;
const isFailing = ({ last_error: error, paused }: Watch) => Boolean(error) && !paused;
const secondsToTime = (seconds: unknown) => (Number(seconds) > 0 ? Number(seconds) * 1000 : undefined);
const nameOf = ({ title, page_title: page, url }: Watch) => String(title || page || url);
const placeOf = ({ url }: Watch) => /^https?:\/\/([^/:?#]+)/.exec(String(url))?.[1];

const todosOf = (lab: Any, watches: Watch[], hasTitles: boolean): Draft<typeof todo>[] => {
  const changed = watches.filter(isChanged).sort((a, b) => b.last_changed - a.last_changed);
  const base = { type: 'other', state: 'open' } as const;
  if (!changed.length) return [];
  if (!hasTitles)
    return [{ ...base, id: ALL, name: 'Changed pages', count: changed.length, link: pageAt(lab, '/?unread=1') }];
  return changed.slice(0, MOST_TITLES).map((watch) => ({
    ...base,
    id: watch.id,
    name: nameOf(watch),
    place: placeOf(watch),
    link: pageAt(lab, `/diff/${watch.id}`),
  }));
};

const jobsOf = (lab: Any, watches: Watch[], info: Row, hasTitles: boolean): Draft<typeof job>[] => {
  const checking = new Set(((info.checking_now ?? []) as Row[]).map(({ uuid }) => uuid));
  const waiting = Number(info.queue_size ?? 0);
  const lastAt = secondsToTime(Math.max(0, ...watches.map(({ last_checked: at }) => at)));
  const whole: Draft<typeof job> = {
    id: ALL,
    name: 'Check of pages',
    state: checking.size || waiting ? 'running' : lastAt ? 'succeeded' : 'scheduled',
    enabled: !info.all_paused,
    lastAt,
    waiting,
    active: checking.size,
    failures: watches.filter(isFailing).length,
    link: pageAt(lab, '/'),
    cannot: ['enable', 'disable'],
  };
  if (!watches.length) return [];
  if (!hasTitles) return [whole];
  const single = [...watches]
    .sort((a, b) => Number(isFailing(b)) - Number(isFailing(a)) || b.last_checked - a.last_checked)
    .slice(0, MOST_TITLES)
    .map((watch): Draft<typeof job> => {
      const at = secondsToTime(watch.last_checked);
      return {
        id: watch.id,
        name: nameOf(watch),
        state: checking.has(watch.id) ? 'running' : isFailing(watch) ? 'failed' : at ? 'succeeded' : 'scheduled',
        enabled: !watch.paused,
        lastAt: at,
        problem: isFailing(watch) ? String(watch.last_error).slice(0, PROBLEM_LENGTH) : undefined,
        link: pageAt(lab, `/edit/${watch.id}`),
      };
    });
  return [whole, ...single];
};

async function collectWatches(lab: Any) {
  const [watches, info] = await Promise.all([readWatches(lab), lab.get<Row>(`${API}/systeminfo`)]);
  const hasTitles = lab.settings.titles === true;
  const failing = hasTitles ? 0 : watches.filter(isFailing).length;
  const link = pageAt(lab, '/');
  return {
    stat: [
      { id: 'pages', name: 'Watched pages', value: watches.length, unit: 'pages', order: 2, link },
      { id: 'changed', name: 'Changed', value: watches.filter(isChanged).length, unit: 'pages', order: 1, link },
    ],
    todo: todosOf(lab, watches, hasTitles),
    job: jobsOf(lab, watches, info, hasTitles),
    issue: await openSince(
      lab,
      failing
        ? [
            {
              id: 'failing',
              name: many(failing, 'page fails', 'pages fail'),
              why: 'The last check failed',
              level: 'look',
              count: failing,
              link,
            },
          ]
        : [],
    ),
  };
}

async function markViewed(lab: Any, id: string) {
  const ids = id === ALL ? (await readWatches(lab)).filter(isChanged).map((watch) => watch.id) : [id];
  const now = Math.ceil(Date.now() / 1000) + 1;
  for (const [index, one] of ids.entries()) {
    lab.step('Marking as viewed…', (index / ids.length) * 100);
    await lab.put(`${API}/watch/${encodeURIComponent(one)}`, { last_viewed: now });
  }
}

const setPaused = async (lab: Any, id: string, paused: boolean) => {
  await lab.put(`${API}/watch/${encodeURIComponent(id)}`, { paused });
  lab.refresh();
};

export default definePlugin({
  id: 'changedetection',
  name: 'changedetection.io',
  what: 'Changed pages and pages that fail',
  about: 'Shows how many watched pages changed and how many fail, and checks them again.',
  group: 'Metrics',
  popular: 54,
  logo: 'changedetection',
  provides: { stat, todo, job, issue },
  finds: {
    images: ['dgtlmoon/changedetection.io', 'ghcr.io/dgtlmoon/changedetection.io', 'linuxserver/changedetection.io'],
    charts: ['changedetection', 'changedetection-io', 'changedetection.io'],
    port: 5000,
    probe: { path: '/', contains: '<title>Change Detection' },
    unlock: [
      { field: 'key', file: '/datastore/changedetection.json', pattern: '"api_access_token":\\s*"([^"]+)"' },
      { field: 'key', file: '/datastore/url-watches.json', pattern: '"api_access_token":\\s*"([^"]+)"' },
    ],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:5000' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { 'x-api-key': '{key}' },
    guide: {
      get: 'Find API key',
      steps: ['Open *Settings*, then *API*', 'Select the text next to *API Key* to copy it'],
      access: 'Everything',
      wide: true,
      why: 'There is one key for everything',
      open: { label: 'Open settings', path: '/settings#api' },
      docs: 'https://changedetection.io/docs/api_v1/index.html',
    },
    test: async (lab) => {
      const { version, watch_count: count } = await lab.get<Row>(`${API}/systeminfo`).catch((error: unknown) => {
        if (error instanceof HostError && error.code === 'denied') throw new HostError('login', 'The API key is wrong');
        throw error;
      });
      if (count === undefined) throw new Error('There is no changedetection.io at this address');
      return { version };
    },
  },
  settings: {
    titles: flag({
      label: 'Titles of pages',
      what: 'Shows every page with its title. When off, only numbers',
      default: false,
    }),
  },
  collect: {
    watches: { every: '2m', run: collectWatches },
  },
  actions: {
    complete: {
      on: 'todo',
      run: async (lab, { item }) => {
        await markViewed(lab, item.id);
        lab.refresh();
      },
    },
    run: {
      on: 'job',
      run: async (lab, { item }) => {
        if (item.id === ALL) await lab.get(`${API}/watch`, { query: { recheck_all: 1 } });
        else await lab.get(`${API}/watch/${encodeURIComponent(item.id)}`, { query: { recheck: 1 } });
        await lab.sleep('2s');
        lab.refresh();
      },
    },
    enable: { on: 'job', run: (lab, { item }) => setPaused(lab, item.id, false) },
    disable: { on: 'job', run: (lab, { item }) => setPaused(lab, item.id, true) },
  },
});
