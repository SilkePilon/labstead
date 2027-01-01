import {
  type Connect,
  type Draft,
  definePlugin,
  download,
  type Finds,
  folder,
  type Lab,
  rate,
  stat,
  volume,
} from '@labstead/sdk';
import { pageAt } from '../_arr/api.ts';

export type Any = Lab<any, any, any>;
export type Download = Draft<typeof download>;
export interface Job extends Omit<Download, 'cannot' | 'link'> {
  doneAt?: number;
  seeders?: number;
  idleSince?: number;
}
export interface Space {
  path?: string;
  free?: number;
  size?: number;
  stored?: number;
  limit?: number;
  stats?: { id: string; name: string; value: number; unit?: string }[];
}
export type Ids = string[] | 'all';
export interface Client {
  list: (lab: Any) => Promise<Job[]>;
  space?: (lab: Any) => Promise<Space>;
  pause?: (lab: Any, ids: Ids) => Promise<unknown>;
  resume?: (lab: Any, ids: Ids) => Promise<unknown>;
  remove: (lab: Any, ids: string[], files: boolean) => Promise<unknown>;
  limit?: (lab: Any, speeds: { download?: number; upload?: number }) => Promise<unknown>;
  slow?: (lab: Any, on: boolean) => Promise<unknown>;
  retry?: (lab: Any, id: string) => Promise<unknown>;
}
export interface About {
  popular: number;
  id: string;
  name: string;
  what: string;
  about: string;
  logo?: string;
  page?: string;
  every?: `${number}s`;
  finds: Finds;
  connect: Connect<any, any>;
  slowSpeed?: boolean;
  uploads?: boolean;
  together?: boolean;
  client: Client;
}

const MINUTE = 60_000;
const SETTLES = 500;
const MOST_OPEN = 200;
const MOST_DONE = 20;
const DONE_FOR = 24 * 60 * MINUTE;
const STALLED_AFTER = 10 * MINUTE;
const GB = 1e9;
const MB = 1e6;
const round = (value: number, digits = 1) => Number(value.toFixed(digits));

const words: [RegExp, NonNullable<Download['type']>][] = [
  [/audio.?book/i, 'audiobook'],
  [/movie|radarr|film/i, 'movie'],
  [/\btv\b|^tv|series|sonarr|show|anime/i, 'series'],
  [/music|lidarr|audio|flac/i, 'music'],
  [/book|readarr|comic|magazine/i, 'book'],
];
export const sortOf = (category: string | undefined): Download['type'] =>
  category ? words.find(([word]) => word.test(category))?.[1] : undefined;

export const ratioOf = (ratio: number | undefined) =>
  ratio !== undefined && ratio >= 0 && Number.isFinite(ratio) ? `Ratio ${ratio.toFixed(2)}` : undefined;

const judge = (job: Job): Job => {
  const { state, problem, speed = 0, seeders, idleSince } = job;
  const stalled = seeders === 0 && idleSince !== undefined && Date.now() - idleSince > STALLED_AFTER;
  return state === 'running' && !problem && !speed && stalled ? { ...job, problem: 'No seeders' } : job;
};
const chosen = (jobs: Job[]): Job[] => {
  const open = jobs.filter(({ state }) => state !== 'succeeded');
  const done = jobs
    .filter(({ state, doneAt = 0 }) => state === 'succeeded' && Date.now() - doneAt < DONE_FOR)
    .sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
  return [...open.slice(0, MOST_OPEN), ...done.slice(0, MOST_DONE)];
};

async function collectQueue(lab: Any, { client, page = '/', together }: About): Promise<Download[]> {
  const [jobs, known] = await Promise.all([client.list(lab), lab.items(download)]);
  const handled = new Set(
    known
      .filter(({ from, problem }) => problem !== undefined && from.every((one) => one.connection !== lab.connection.id))
      .flatMap(({ from }) => from.map(({ id }) => id.toLowerCase())),
  );
  return chosen(jobs)
    .filter(({ id }) => !handled.has(id.toLowerCase()))
    .map((job) => {
      const { doneAt: _done, seeders: _seeders, idleSince: _idle, ...item } = judge(job);
      const { state } = item;
      const open = state === 'running' || state === 'scheduled';
      return {
        ...item,
        speed: state === 'running' ? item.speed : undefined,
        timeLeft: state === 'running' ? item.timeLeft : undefined,
        progress: Math.max(0, Math.min(100, item.progress)),
        link: pageAt(lab, page),
        cannot: [
          ...(client.pause && !together && open ? [] : ['pause']),
          ...(client.resume && !together && state === 'stopped' ? [] : ['resume']),
          ...(client.retry && state === 'failed' ? [] : ['retry']),
        ],
      };
    });
}

async function collectSpace(lab: Any, { client, name, page = '/' }: About) {
  const { path, free, size, stored = 0, limit, stats = [] } = await client.space!(lab);
  const link = pageAt(lab, page);
  const known = free !== undefined && size !== undefined && size >= free && size > 0;
  const folders: Draft<typeof folder>[] = path
    ? [
        {
          id: 'downloads',
          name: 'Downloads',
          link,
          type: 'downloads',
          path,
          size: Math.round(stored),
          volume: known ? 'downloads' : undefined,
        },
      ]
    : [];
  const volumes: Draft<typeof volume>[] = known
    ? [
        {
          id: 'downloads',
          name: `Downloads of ${name}`,
          link,
          state: 'healthy',
          type: 'folder',
          path,
          used: size - free,
          size,
        },
      ]
    : [];
  const numbers: Draft<typeof stat>[] = [
    ...stats,
    ...(free === undefined ? [] : [{ id: 'free', name: 'Free space', value: round(free / GB), unit: 'GB' }]),
    ...(limit ? [{ id: 'limit', name: 'Download limit', value: round(limit / MB, 2), unit: 'MB/s' }] : []),
  ].map((one, order) => ({ ...one, order: order + 1 }));
  return { folder: folders, volume: volumes, stat: numbers };
}

const control = (name: string, icon: string, busy: string, done: string) => ({
  name,
  icon,
  permission: 'requests' as const,
  busy,
  done,
});

function actionsOf({ client, uploads = true, together }: About) {
  const { pause, resume, remove, limit, slow, retry } = client;
  const again = async (lab: Any) => {
    await lab.sleep(SETTLES);
    lab.refresh();
  };
  const all = { on: 'download' } as const;
  return {
    ...(pause &&
      !together && {
        pause: {
          ...all,
          when: { state: ['running', 'scheduled'] },
          run: async (lab: Any, { item }: any) => {
            await pause(lab, [item.id]);
            await again(lab);
          },
        },
      }),
    ...(pause && {
      pauseAll: {
        ...control('Pause downloads', 'pause', 'Pausing…', 'Paused'),
        run: async (lab: Any) => {
          await pause(lab, 'all');
          await again(lab);
        },
      },
    }),
    ...(resume &&
      !together && {
        resume: {
          ...all,
          when: { state: ['stopped'] },
          run: async (lab: Any, { item }: any) => {
            await resume(lab, [item.id]);
            await again(lab);
          },
        },
      }),
    ...(resume && {
      resumeAll: {
        ...control('Resume downloads', 'play', 'Resuming…', 'Resumed'),
        run: async (lab: Any) => {
          await resume(lab, 'all');
          await again(lab);
        },
      },
    }),
    ...(retry && {
      retry: {
        ...all,
        ...control('Retry', 'restart', 'Retrying…', 'Started again'),
        when: { state: ['failed'] },
        run: async (lab: Any, { item }: any) => {
          await retry(lab, item.id);
          await again(lab);
        },
      },
    }),
    remove: {
      ...all,
      run: async (lab: Any, { item, input }: any) => {
        await remove(lab, [item.id], Boolean(input.files));
        await again(lab);
      },
    },
    ...(slow && {
      slow: {
        ...control('Slow down downloads', 'down', 'Slowing down…', 'Slowed down'),
        run: async (lab: Any) => {
          await slow(lab, true);
          await again(lab);
        },
      },
      fast: {
        ...control('Full download speed', 'speed', 'Changing…', 'Full speed'),
        run: async (lab: Any) => {
          await slow(lab, false);
          await again(lab);
        },
      },
    }),
    ...(limit && {
      limit: {
        ...control('Set speed limits', 'speed', 'Changing…', 'Changed'),
        what: 'An empty speed has no limit.',
        input: {
          download: rate({ optional: true, label: 'Download' }),
          ...(uploads && { upload: rate({ optional: true, label: 'Upload' }) }),
        },
        run: async (lab: Any, { input }: any) => {
          await limit(lab, input);
          await again(lab);
        },
      },
    }),
  };
}

export const defineClient = (about: About) =>
  definePlugin({
    id: about.id,
    name: about.name,
    what: about.what,
    about: about.about,
    group: 'Media',
    popular: about.popular,
    logo: about.logo ?? about.id,
    provides: about.client.space ? { download, folder, volume, stat } : { download },
    finds: about.finds,
    connect: about.connect,
    settings: about.slowSpeed
      ? { slowSpeed: rate({ default: 1_250_000, min: 1000, label: 'Speed when slowed down' }) }
      : {},
    collect: {
      queue: {
        every: about.every ?? '10s',
        gives: ['download'],
        run: async (lab: Any) => ({ download: await collectQueue(lab, about) }),
      },
      ...(about.client.space && {
        space: {
          every: '2m' as const,
          gives: ['folder', 'volume', 'stat'],
          run: (lab: Any) => collectSpace(lab, about),
        },
      }),
    },
    actions: actionsOf(about),
  } as any);
