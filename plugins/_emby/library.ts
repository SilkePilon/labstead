import type { Draft, event, stat } from '@labstead/sdk';
import { type Any, DAY, listOf, many, pageAt, type Row, timeOf } from '../_media/api.ts';
import { inSteps, type Steps } from '../_media/scan.ts';
import { type FolderType, fillShelves, type Shelf, type Title } from '../_media/shelf.ts';
import { type Folder, foldersOf, idOf, type Product } from './product.ts';
import { sessionsOf } from './sessions.ts';

const PAGE = 200;
const PLAYED_PAGE = 500;
const NEWEST = 40;

const contents: Record<string, { type: FolderType; holds: string }> = {
  movies: { type: 'movies', holds: 'Movie' },
  tvshows: { type: 'series', holds: 'Episode' },
  music: { type: 'music', holds: 'Audio' },
  musicvideos: { type: 'videos', holds: 'MusicVideo' },
  books: { type: 'books', holds: 'Book,AudioBook' },
  audiobooks: { type: 'books', holds: 'Audio,AudioBook' },
  homevideos: { type: 'videos', holds: 'Video,Movie,Photo' },
  photos: { type: 'photos', holds: 'Video,Photo' },
  mixed: { type: 'videos', holds: 'Movie,Episode,Video' },
};
const contentOf = ({ CollectionType }: Folder) => contents[CollectionType || 'mixed'];

const holderOf = (item: Row): { id: string; name: string } => {
  if (item.Type === 'Episode') return { id: item.SeriesId ?? item.Id, name: item.SeriesName ?? item.Name };
  if (item.Type === 'Audio') {
    const artist = item.AlbumArtist ?? listOf<string>(item.Artists)[0];
    return { id: item.AlbumId ?? item.Id, name: [item.Album ?? item.Name, artist].filter(Boolean).join(', ') };
  }
  return { id: item.Id, name: item.Name };
};

const sizeOf = (item: Row) => {
  const files = new Map(listOf<Row>(item.MediaSources).map(({ Path, Id, Size }) => [Path ?? Id, Number(Size) || 0]));
  return [...files.values()].reduce((sum, size) => sum + size, 0) || Number(item.Size) || 0;
};

async function* readPlayed(first: Any): Steps<Map<string, number>> {
  let lab = first;
  const played = new Map<string, number>();
  const users = await lab.get<Row[]>('/Users');
  for (const { Id: userId } of users) {
    for (let startIndex = 0; ; startIndex += PLAYED_PAGE) {
      const { Items } = await lab.get<{ Items: Row[] }>('/Items', {
        query: {
          ...{ userId, startIndex, limit: PLAYED_PAGE, recursive: true },
          ...{ sortBy: 'DatePlayed', sortOrder: 'Descending', enableImages: false, enableTotalRecordCount: false },
          ...{ includeItemTypes: 'Movie,Episode,Audio,MusicVideo,Book,AudioBook,Video' },
          fields: 'UserDataLastPlayedDate',
        },
      });
      const dated = Items.filter(({ UserData }) => UserData?.LastPlayedDate);
      for (const item of dated) {
        const { id } = holderOf(item);
        played.set(id, Math.max(played.get(id) ?? 0, timeOf(item.UserData.LastPlayedDate) ?? 0));
      }
      if (dated.length < PLAYED_PAGE) break;
      lab = yield;
    }
    lab = yield;
  }
  return played;
}

async function* readTitles(first: Any, folder: Folder, holds: string): Steps<Map<string, Map<string, Title>>> {
  let lab = first;
  const places = listOf(folder.Locations);
  const found = new Map<string, Map<string, Title>>();
  for (let startIndex = 0; ; startIndex += PAGE) {
    const { Items } = await lab.get<{ Items: Row[] }>('/Items', {
      query: {
        ...{ parentId: idOf(folder), startIndex, limit: PAGE, recursive: true, includeItemTypes: holds },
        ...{ sortBy: 'DateCreated', sortOrder: 'Ascending', enableImages: false, enableTotalRecordCount: false },
        fields: 'MediaSources,Path,DateCreated',
      },
    });
    for (const item of Items) {
      const place = places.find((path) => String(item.Path ?? '').startsWith(path)) ?? places[0] ?? '';
      const titles = found.get(place) ?? new Map<string, Title>();
      found.set(place, titles);
      const { id, name } = holderOf(item);
      const title = titles.get(id) ?? { name, size: 0 };
      title.size += sizeOf(item);
      title.addedAt = Math.max(title.addedAt ?? 0, timeOf(item.DateCreated) ?? 0) || undefined;
      titles.set(id, title);
    }
    if (Items.length < PAGE) return found;
    lab = yield;
  }
}

const lastPart = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

export const libraryOf = ({ id: plugin, pages }: Product) =>
  inSteps(12 * 60 * 60_000, async function* (first) {
    let lab = first;
    const shelves: Shelf[] = [];
    const folders = await foldersOf(lab);
    const played = yield* readPlayed(lab);
    lab = yield;
    const playing = new Set((await sessionsOf(lab)).map(({ NowPlayingItem }) => holderOf(NowPlayingItem).id));
    for (const folder of folders) {
      const content = contentOf(folder);
      if (!content) continue;
      const found = yield* readTitles(lab, folder, content.holds);
      lab = yield;
      for (const [index, [path, titles]] of [...found].entries()) {
        shelves.push({
          id: index ? `${idOf(folder)}-${index + 1}` : idOf(folder),
          name: index ? `${folder.Name} in ${lastPart(path)}` : folder.Name,
          type: content.type,
          path: path || undefined,
          link: pageAt(lab, pages.libraries),
          titles: [...titles].map(([id, title]) => ({
            ...title,
            playedAt: played.get(id),
            playing: playing.has(id) || undefined,
          })),
        });
      }
    }
    return fillShelves(lab, plugin, shelves);
  });

const counted: [key: string, id: string, name: string, unit: string][] = [
  ['MovieCount', 'movies', 'Movies', 'movies'],
  ['SeriesCount', 'series', 'Series', 'series'],
  ['EpisodeCount', 'episodes', 'Episodes', 'episodes'],
  ['AlbumCount', 'albums', 'Albums', 'albums'],
  ['SongCount', 'songs', 'Songs', 'songs'],
  ['BookCount', 'books', 'Books', 'books'],
];
export async function collectCounts(lab: Any, { pages }: Product): Promise<Draft<typeof stat>[]> {
  const [counts, users] = await Promise.all([lab.get<Row>('/Items/Counts'), lab.get<Row[]>('/Users')]);
  return [
    ...counted
      .filter(([key]) => counts[key] > 0)
      .map(([key, id, name, unit], order) => ({
        ...{ id, name, unit, order: order + 1 },
        value: Number(counts[key]),
        link: pageAt(lab, pages.home),
      })),
    { id: 'users', name: 'Users', value: users.length, unit: 'users', order: 10, link: pageAt(lab, pages.users) },
  ];
}

const groupOf = (item: Row) =>
  item.Type === 'Episode'
    ? `${item.SeriesId}-${item.ParentIndexNumber}-${Math.floor(timeOf(item.DateCreated)! / DAY)}`
    : item.Id;
const addedName = (items: Row[]) => {
  const [item] = items as [Row, ...Row[]];
  if (item.Type === 'MusicAlbum') return [item.Name, item.AlbumArtist].filter(Boolean).join(', ');
  if (item.Type !== 'Episode') return String(item.Name);
  const season = item.ParentIndexNumber ? `season ${item.ParentIndexNumber}` : 'specials';
  const what = items.length > 1 ? many(items.length, 'episode') : `episode ${item.IndexNumber ?? item.Name}`;
  return `${item.SeriesName}, ${season}, ${what}`;
};
export async function collectAdded(lab: Any, { pages }: Product): Promise<Draft<typeof event>[]> {
  const { Items } = await lab.get<{ Items: Row[] }>('/Items', {
    query: {
      ...{ recursive: true, limit: NEWEST, sortBy: 'DateCreated', sortOrder: 'Descending', fields: 'DateCreated' },
      ...{ includeItemTypes: 'Movie,Episode,MusicAlbum,Book,AudioBook', enableImages: false },
      enableTotalRecordCount: false,
    },
  });
  const groups = Map.groupBy(
    Items.filter(({ DateCreated }) => timeOf(DateCreated)),
    groupOf,
  );
  return [...groups].map(([id, items]) => ({
    id: `added-${id}`,
    name: addedName(items),
    link: pageAt(lab, pages.item(items[0]!.SeriesId ?? items[0]!.Id, items[0]!.ServerId)),
    at: timeOf(items[0]!.DateCreated)!,
    type: 'other',
    reason: 'Added to the library',
    level: 'info',
  }));
}
