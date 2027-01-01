import type { app, folder, Item, machine, part, route } from '@labstead/sdk';
import type { Core } from '../core.ts';
import type { StoreEntry } from './format.ts';

export type App = Item<typeof app>;
export type Part = Item<typeof part>;
export type Machine = Item<typeof machine>;
type Like = StoreEntry['folders'][string]['like'];

const words: Record<Like, RegExp> = {
  series: /^(tv|tvshows|tv-shows|shows|series|tvseries)$/i,
  movies: /^(movies?|films?)$/i,
  music: /^music$/i,
  books: /^(books?|audiobooks?|ebooks|comics|manga|library)$/i,
  photos: /^(photos?|pictures|images|upload)$/i,
  videos: /^videos?$/i,
  downloads: /^(downloads?|complete|torrents)$/i,
  files: /^(files?|documents?|shared?|folder|srv)$/i,
  other: /^$/,
};
const usual: Record<Like, string> = {
  series: '/srv/media/series',
  movies: '/srv/media/movies',
  music: '/srv/media/music',
  books: '/srv/media/books',
  photos: '/srv/media/photos',
  videos: '/srv/media/videos',
  downloads: '/srv/downloads',
  files: '/srv/files',
  other: '/srv',
};

const lastOf = (path: string) => path.replace(/\/+$/, '').split('/').at(-1)!;
export const mostOften = (values: (string | undefined)[]): string | undefined => {
  const counts = new Map<string, number>();
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort(([, one], [, two]) => two - one)[0]?.[0];
};
export const imagePath = (image: string) => {
  const [first = '', ...rest] = image
    .toLowerCase()
    .replace(/@.*$/, '')
    .replace(/:[^/:]*$/, '')
    .split('/');
  return (rest.length && /[.:]/.test(first) ? rest : [first, ...rest]).join('/').replace(/^(docker\/)?library\//, '');
};
export const mainOf = ({ services }: StoreEntry) =>
  Object.values(services).find((service) => service.web !== undefined) ?? Object.values(services)[0]!;
export const imagesOf = (entry: StoreEntry) =>
  new Set([mainOf(entry).image!, ...entry.also].map((image) => imagePath(image)));

export const createAround = (core: Core) => {
  const from = (item: { from: Item['from'] }, connection: string) =>
    item.from.some((source) => source.connection === connection);
  const parts = (connection?: string) =>
    core.items.all<typeof part>('part').filter((one) => !connection || from(one, connection)) as Part[];
  const claims = new Map<string, { connection: string; ports: Map<number, string> }>();
  const claimed = (connection: string) =>
    new Map([...claims.values()].flatMap((one) => (one.connection === connection ? [...one.ports] : [])));
  return {
    parts,
    claimed,
    claim(key: string, connection: string, ports: Map<number, string>) {
      claims.set(key, { connection, ports });
      return () => void claims.delete(key);
    },
    machines: (connection: string) =>
      core.items
        .all<typeof machine>('machine')
        .filter((one) => from(one, connection) && one.takesApps !== false) as Machine[],
    installed(entry: StoreEntry, connection?: string): App | undefined {
      const images = imagesOf(entry);
      const found = parts(connection).find((one) => one.image && one.app && images.has(imagePath(one.image)));
      return found && (core.items.one<typeof app>('app', found.app!) as App | undefined);
    },
    folder(like: Like, connection: string): string {
      const seen = parts(connection).flatMap(({ mounts = [] }) =>
        mounts.filter(({ inside, outside }) => outside?.startsWith('/') && words[like].test(lastOf(inside))),
      );
      const scanned = core.items.all<typeof folder>('folder').find((one) => one.type === like && one.path);
      return mostOften(seen.map(({ outside }) => outside)) ?? scanned?.path ?? usual[like];
    },
    ports: (connection: string) =>
      new Map([
        ...parts(connection).flatMap((one) =>
          (one.ports ?? []).flatMap(({ outside }) => (outside ? [[outside, one.name] as const] : [])),
        ),
      ]),
    domain(platform: string | undefined): { domain: string; secure: boolean } | undefined {
      const mine = core.items.all<typeof route>('route').filter((one) => {
        const owner = one.app && core.items.one<typeof app>('app', one.app);
        return owner && (!platform || owner.platform === platform) && one.host.split('.').length > 2;
      });
      const domain = mostOften(mine.map(({ host }) => host.slice(host.indexOf('.') + 1)));
      return domain
        ? { domain, secure: mine.some(({ host, encrypted }) => encrypted === true && host.endsWith(`.${domain}`)) }
        : undefined;
    },
    variables: async (connection: string, names: string[]): Promise<Record<string, string>> => {
      const running = parts(connection).filter(({ state }) => state === 'running');
      const near = running.filter(({ image = '' }) => image.includes('linuxserver')).concat(running);
      const seen = await Promise.all(
        [...new Set(near)]
          .slice(0, 6)
          .map((one) =>
            core.plugins
              .call<{ variables?: Record<string, string> } | null>(
                connection,
                ['inspect', 'read'],
                { item: core.items.view('part', one.id, connection) ?? one } as never,
                { me: core.access.system('store') },
                { timeoutMs: 5000 },
              )
              .catch(() => null),
          ),
      );
      return Object.fromEntries(
        names.flatMap((name) => {
          const value = mostOften(seen.map((one) => one?.variables?.[name]));
          return value ? [[name, value]] : [];
        }),
      );
    },
  };
};
export type Around = ReturnType<typeof createAround>;
