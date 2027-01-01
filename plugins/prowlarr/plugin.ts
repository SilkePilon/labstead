import { type Draft, definePlugin, issue, stat } from '@labstead/sdk';
import { type Any, pageAt, type Row, timeOf } from '../_arr/api.ts';
import { connectOf } from '../_arr/connect.ts';
import { readEntries } from '../_arr/entries.ts';
import { collectHealth } from '../_arr/health.ts';
import { indexer } from '../_arr/indexer.ts';
import { findsOf } from '../_arr/product.ts';

const service = {
  name: 'Prowlarr',
  api: '/api/v1',
  docs: 'https://wiki.servarr.com/prowlarr/settings#security',
  port: 9696,
  env: 'PROWLARR',
  images: [
    'lscr.io/linuxserver/prowlarr',
    'linuxserver/prowlarr',
    'ghcr.io/linuxserver/prowlarr',
    'ghcr.io/home-operations/prowlarr',
    'ghcr.io/hotio/prowlarr',
    'ghcr.io/binhex/arch-prowlarr',
    'binhex/arch-prowlarr',
  ],
  charts: ['prowlarr'],
} as const;

const at = (path: string) => `${service.api}${path}`;
const access = { public: 'public', private: 'private', semiprivate: 'semiPrivate' } as const;

const readIndexers = (lab: Any) =>
  readEntries(lab, at('/indexer'), ({ id, name, enable, protocol, privacy }) => ({
    id: Number(id),
    name: String(name),
    enable: enable !== false,
    protocol: String(protocol ?? '').toLowerCase(),
    privacy: String(privacy ?? '').toLowerCase(),
  }));

async function collectIndexers(lab: Any): Promise<{ indexer: Draft<typeof indexer>[]; stat: Draft<typeof stat>[] }> {
  const [list, troubles, { indexers: counts }] = await Promise.all([
    readIndexers(lab),
    lab.get<Row[]>(at('/indexerstatus')),
    lab.get<{ indexers: Row[] | null }>(at('/indexerstats')),
  ]);
  const trouble = new Map(troubles.map((row) => [row.indexerId, row]));
  const counted = new Map((counts ?? []).map((row) => [row.indexerId, row]));
  const items = list.map(({ id, name, enable, protocol, privacy }): Draft<typeof indexer> => {
    const numbers = counted.get(id) ?? {};
    const pausedUntil = timeOf(trouble.get(id)?.disabledTill);
    const failing = enable && pausedUntil !== undefined && pausedUntil > Date.now();
    const sum = (...keys: string[]) => keys.reduce((total, key) => total + Number(numbers[key] ?? 0), 0);
    return {
      id: String(id),
      name,
      link: pageAt(lab, '/'),
      state: enable ? (failing ? 'failing' : 'working') : 'disabled',
      type: protocol === 'usenet' || protocol === 'torrent' ? protocol : undefined,
      access: access[privacy as keyof typeof access],
      queries: sum('numberOfQueries', 'numberOfRssQueries'),
      failures: sum('numberOfFailedQueries', 'numberOfFailedRssQueries'),
      grabs: sum('numberOfGrabs'),
      responseTime: numbers.averageResponseTime || undefined,
      pausedUntil: failing ? pausedUntil : undefined,
      problem: failing ? 'Paused after a failed search' : undefined,
      cannot: [enable ? 'enable' : 'disable'],
    };
  });
  return {
    indexer: items,
    stat: [
      { id: 'indexers', name: 'Indexers', value: items.length, unit: 'indexers', order: 1 },
      {
        id: 'grabs',
        name: 'Added releases',
        value: items.reduce((sum, { grabs = 0 }) => sum + grabs, 0),
        unit: 'releases',
        order: 2,
      },
    ],
  };
}

const enable = async (lab: Any, id: string, on: boolean) => {
  await lab.put(at('/indexer/bulk'), { ids: [Number(id)], enable: on });
  lab.refresh('indexers');
};

export default definePlugin({
  id: 'prowlarr',
  name: 'Prowlarr',
  what: 'Indexers and their searches',
  about: 'Shows which indexers work, how often they are searched and how fast they answer, and tests them.',
  group: 'Media',
  popular: 84,
  logo: 'prowlarr',
  provides: { indexer, stat, issue },
  finds: findsOf({ ...service, images: [...service.images], charts: [...service.charts] }),
  connect: connectOf(service),
  collect: {
    indexers: { every: '5m', gives: ['indexer', 'stat'], run: collectIndexers },
    health: {
      every: '5m',
      gives: ['issue'],
      run: async (lab) => ({
        issue: await collectHealth(lab, service.api, service.name, (path) => pageAt(lab, path)),
      }),
    },
  },
  actions: {
    test: {
      on: 'indexer',
      run: async (lab, { item }) => {
        const whole = await lab.get<Row>(at(`/indexer/${item.id}`));
        await lab.post(at('/indexer/test'), whole, { timeout: '100s' });
        lab.refresh();
      },
    },
    enable: { on: 'indexer', when: { state: ['disabled'] }, run: (lab, { item }) => enable(lab, item.id, true) },
    disable: {
      on: 'indexer',
      when: { state: ['working', 'failing'] },
      run: (lab, { item }) => enable(lab, item.id, false),
    },
    testAll: {
      name: 'Test indexers',
      icon: 'activity',
      permission: 'requests',
      busy: 'Testing…',
      done: 'Tested',
      timeout: '5m',
      run: async (lab) => {
        const results = await lab.post<Row[]>(at('/indexer/testall'), undefined, { timeout: '4m', ok: [400] });
        const failed = results.filter(({ isValid }) => !isValid).length;
        lab.note(
          results.length === 0
            ? 'No enabled indexers'
            : failed
              ? `${failed} of ${results.length} failed`
              : 'All indexers work',
        );
        lab.refresh();
      },
    },
  },
});
