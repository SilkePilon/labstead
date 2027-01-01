import {
  type Connect,
  count,
  definePlugin,
  event,
  type Finds,
  folder,
  HostError,
  job,
  stat,
  stream,
  unused,
} from '@labstead/sdk';
import type { Any, Row } from '../_media/api.ts';
import { collectAdded, collectCounts, libraryOf } from './library.ts';
import type { Product } from './product.ts';
import { collectStreams, stopStream } from './sessions.ts';
import { collectTasks, runTask, scanLibraries, stopTask } from './tasks.ts';

interface Description extends Product {
  what: string;
  about: string;
  finds: Finds;
  headers: Record<string, string>;
  guide: NonNullable<Connect<any, any>['guide']>;
  is: (info: Row) => boolean;
  oldest: [major: number, minor: number];
}

const testOf =
  ({ name, is, oldest }: Description) =>
  async (lab: Any) => {
    const info = await lab.get<Row | string>('/System/Info/Public').catch((error: unknown) => {
      if (error instanceof HostError && error.code === 'missing')
        throw new Error(`There is no ${name} at this address`);
      throw error;
    });
    if (typeof info !== 'object' || !info?.Version || !is(info)) throw new Error(`There is no ${name} at this address`);
    const [major = 0, minor = 0] = String(info.Version).split('.').map(Number);
    if (major < oldest[0] || (major === oldest[0] && minor < oldest[1]))
      throw new Error(`This version is too old, ${oldest.join('.')} or newer is needed`);
    await lab.get('/System/Info');
    return { name: info.ServerName || name, version: info.Version, same: info.Id };
  };

export const defineServer = (product: Description) => {
  const library = libraryOf(product);
  return definePlugin({
    id: product.id,
    name: product.name,
    what: product.what,
    about: product.about,
    group: 'Media',
    popular: product.popular,
    logo: product.id,
    provides: { stream, stat, job, folder, unused, event },
    finds: product.finds,
    connect: {
      fields: {
        address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8096' },
        key: { type: 'secret', label: 'API key' },
      },
      headers: product.headers,
      guide: product.guide,
      test: testOf(product),
    },
    settings: {
      unplayed: count({ default: 12, min: 1, max: 120, unit: 'months', label: 'Unplayed after' }),
    },
    collect: {
      streams: {
        every: '5s',
        gives: ['stream'],
        run: async (lab) => ({ stream: await collectStreams(lab, product) }),
      },
      jobs: { every: '1m', gives: ['job'], run: async (lab) => ({ job: await collectTasks(lab, product) }) },
      counts: { every: '15m', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab, product) }) },
      added: { every: '15m', gives: ['event'], run: async (lab) => ({ event: await collectAdded(lab, product) }) },
      library: { every: '10m', gives: ['folder', 'unused'], run: (lab) => library.read(lab) },
    },
    actions: {
      stop: {
        on: ['stream', 'job'],
        run: async (lab, { item, input }) => {
          if (item.kind === 'job') {
            await stopTask(lab, item.id);
            lab.refresh('jobs');
            return;
          }
          await stopStream(lab, product, item.id, (input as { message?: string }).message);
          lab.refresh('streams');
        },
      },
      run: {
        on: 'job',
        timeout: '6h',
        run: async (lab, { item }) => {
          await runTask(lab, item.id);
          lab.refresh('jobs');
        },
      },
      scan: {
        on: 'folder',
        timeout: '6h',
        run: async (lab) => {
          await scanLibraries(lab);
          library.again();
          for (const collector of ['library', 'counts', 'added', 'jobs']) lab.refresh(collector);
        },
      },
    },
  });
};
