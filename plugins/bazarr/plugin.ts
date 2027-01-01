import { type Draft, definePlugin, HostError, HttpError, issue, missing, stat } from '@labstead/sdk';
import { type Any, pageAt, type Row } from '../_arr/api.ts';
import { issueId, sinceOf } from '../_arr/health.ts';

const MOST = 50;
const sorts = {
  episode: {
    list: '/api/episodes/wanted',
    id: 'sonarrEpisodeId',
    ask: 'episodeid',
    subtitles: '/api/episodes/subtitles',
  },
  movie: { list: '/api/movies/wanted', id: 'radarrId', ask: 'radarrid', subtitles: '/api/movies/subtitles' },
} as const;
type Sort = keyof typeof sorts;

const languageOf = ({ name, forced, hi }: Row) => `${name}${forced ? ' forced' : ''}${hi ? ' for the deaf' : ''}`;
const listed = (texts: string[]) =>
  texts.length < 2 ? texts.join('') : `${texts.slice(0, -1).join(', ')} or ${texts.at(-1)}`;
const placeOf = (text: string) => {
  const [, season, episode] = /^(\d+)x(\d+)$/.exec(text) ?? [];
  return season === undefined ? text : `Season ${season}, episode ${episode}`;
};
const readWanted = (lab: Any, sort: Sort) =>
  lab.get<{ data: Row[]; total: number }>(sorts[sort].list, { query: { start: 0, length: MOST } });

const itemOf = (lab: Any, sort: Sort, row: Row): Draft<typeof missing> => ({
  id: `${sort}-${row[sorts[sort].id]}`,
  name: String(sort === 'movie' ? row.title : row.seriesTitle),
  note: sort === 'movie' ? undefined : placeOf(String(row.episode_number)),
  link: pageAt(lab, sort === 'movie' ? `/movies/${row.radarrId}` : `/series/${row.sonarrSeriesId}`),
  type: sort === 'movie' ? 'movie' : 'series',
  reason: `No ${listed((row.missing_subtitles as Row[]).map(languageOf))} subtitles`,
  cannot: ['accept', 'skip'],
});

async function collectWanted(lab: Any) {
  const [episodes, movies] = await Promise.all([readWanted(lab, 'episode'), readWanted(lab, 'movie')]);
  const total = (id: string, name: string, value: number, order: number): Draft<typeof stat> => ({
    id,
    name,
    value,
    unit: 'missing',
    order,
  });
  return {
    missing: [
      ...episodes.data.map((row) => itemOf(lab, 'episode', row)),
      ...movies.data.map((row) => itemOf(lab, 'movie', row)),
    ],
    stat: [
      total('episodes', 'Episodes without subtitles', episodes.total, 1),
      total('movies', 'Movies without subtitles', movies.total, 2),
    ],
  };
}

async function collectIssues(lab: Any): Promise<Draft<typeof issue>[]> {
  const [health, providers] = await Promise.all([
    lab.get<{ data: Row[] }>('/api/system/health'),
    lab.get<{ data: Row[] }>('/api/providers'),
  ]);
  const found = [
    ...health.data.map(({ object, issue: why }) => ({ source: 'health', name: String(object), why: String(why) })),
    ...providers.data
      .filter(({ status }) => !/^(good|history)$/i.test(String(status)))
      .map(({ name, status }) => ({ source: 'provider', name: `Provider ${name} is paused`, why: String(status) })),
  ];
  const ids = await Promise.all(found.map(({ source, name }) => issueId(lab, source, name)));
  const since = await sinceOf(lab, ids);
  return found.map(({ source, name, why }, index) => ({
    id: ids[index]!,
    name: `Bazarr: ${name}`,
    why: why.slice(0, 300),
    link: pageAt(lab, source === 'provider' ? '/system/providers' : '/system/status'),
    level: 'look' as const,
    since: since[ids[index]!]!,
  }));
}

const LONGEST = 120;
const readJobs = async (lab: Any): Promise<Row[]> =>
  (await lab.get<{ data?: Row[] } | null>('/api/system/jobs', { ok: [404] }).catch(() => null))?.data ?? [];
const newestOf = (jobs: Row[]) => Math.max(0, ...jobs.map(({ job_id }) => Number(job_id)));
async function waitForJobs(lab: Any, after: number): Promise<boolean> {
  for (let second = 0; second < LONGEST; second++) {
    const jobs = (await readJobs(lab)).filter(({ job_id }) => Number(job_id) > after);
    if (!jobs.some(({ status }) => status === 'pending' || status === 'running')) return true;
    await lab.sleep('1s');
  }
  return false;
}

async function search(lab: Any, id: string): Promise<void> {
  const [sort, number] = id.split('-') as [Sort, string];
  const { list, ask, subtitles } = sorts[sort];
  const read = async () => (await lab.get<{ data: Row[] }>(list, { query: { [`${ask}[]`]: number } })).data[0];
  const row = await read();
  if (!row) {
    lab.note('Nothing is missing any more');
    return;
  }
  const newest = newestOf(await readJobs(lab));
  for (const wanted of row.missing_subtitles as Row[]) {
    lab.step(`Searching ${languageOf(wanted)}`);
    await lab
      .patch(subtitles, undefined, {
        query: {
          [ask]: number,
          ...(sort === 'episode' ? { seriesid: row.sonarrSeriesId } : {}),
          language: wanted.code2,
          forced: wanted.forced ? 'True' : 'False',
          hi: wanted.hi ? 'True' : 'False',
        },
        timeout: '2m',
      })
      .catch((error: unknown) => {
        if (error instanceof HttpError && error.status === 409)
          throw new Error('Bazarr cannot save the file. Check the folders in Bazarr');
        throw error;
      });
  }
  if (!(await waitForJobs(lab, newest))) {
    lab.note('The search continues in Bazarr');
    return;
  }
  const left = await read();
  const count = (row.missing_subtitles as Row[]).length - ((left?.missing_subtitles as Row[] | undefined) ?? []).length;
  lab.note(count > 0 ? `Found ${count} of ${row.missing_subtitles.length}` : 'No subtitles found');
}

export default definePlugin({
  id: 'bazarr',
  name: 'Bazarr',
  what: 'Missing subtitles',
  about: 'Shows episodes and movies without the wanted subtitles and problems of providers, and searches again.',
  group: 'Media',
  popular: 74,
  logo: 'bazarr',
  provides: { missing, stat, issue },
  finds: {
    images: [
      'lscr.io/linuxserver/bazarr',
      'linuxserver/bazarr',
      'ghcr.io/linuxserver/bazarr',
      'ghcr.io/home-operations/bazarr',
      'ghcr.io/hotio/bazarr',
    ],
    charts: ['bazarr'],
    port: 6767,
    probe: { path: '/', contains: '<title>Bazarr</title>' },
    unlock: [
      {
        field: 'key',
        file: '/config/config/config.yaml',
        pattern: '^auth:\\n(?:  .*\\n)*?  apikey: [\'"]?([0-9a-f]+)',
      },
      { field: 'key', file: '/config/config/config.ini', pattern: '^\\[auth\\][^\\[]*?^apikey\\s*=\\s*(\\w+)' },
    ],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:6767' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { 'X-API-KEY': '{key}' },
    guide: {
      get: 'Get API key',
      steps: ['Open *Settings*, then *General*', 'Copy the text next to *API Key* under *Security*'],
      access: 'Everything in Bazarr',
      why: 'Bazarr has one key, and it allows everything',
      wide: true,
      open: { label: 'Open settings', path: '/settings/general' },
      docs: 'https://wiki.bazarr.media/Additional-Configuration/Settings/',
    },
    test: async (lab) => {
      const answer = await lab.get<{ data?: Row } | string>('/api/system/status').catch((error: unknown) => {
        if (error instanceof HostError && error.code === 'missing')
          throw new Error('There is no Bazarr here. Check the address, with the base URL');
        throw error;
      });
      if (typeof answer !== 'object' || !answer?.data?.bazarr_version)
        throw new Error('There is no Bazarr at this address');
      return { name: 'Bazarr', version: String(answer.data.bazarr_version) };
    },
  },
  collect: {
    wanted: { every: '15m', gives: ['missing', 'stat'], run: collectWanted },
    health: { every: '5m', gives: ['issue'], run: async (lab) => ({ issue: await collectIssues(lab) }) },
  },
  actions: {
    search: {
      on: 'missing',
      timeout: '15m',
      run: async (lab, { item }) => {
        await search(lab, item.id);
        lab.refresh('wanted');
      },
    },
    resetProviders: {
      name: 'Reset providers',
      what: 'Uses paused providers again at once.',
      icon: 'restart',
      permission: 'requests',
      busy: 'Resetting…',
      done: 'Reset',
      run: async (lab) => {
        await lab.post('/api/providers', undefined, { form: { action: 'reset' } });
        lab.refresh('health');
      },
    },
  },
});
