import { type Draft, folder, type unused } from '@labstead/sdk';
import { type Any, MONTH, many, sumOf } from './api.ts';

const SHOWN = 100;
const MOST = 300;

export type FolderType = Draft<typeof folder>['type'];
export interface Title {
  name: string;
  size: number;
  addedAt?: number;
  playedAt?: number;
  playing?: boolean;
}
export interface Shelf {
  id: string;
  name: string;
  type: FolderType;
  path?: string;
  link?: string;
  titles: Title[];
}

const wordsOf: Partial<Record<FolderType, [one: string, more: string]>> = {
  movies: ['movie', 'movies'],
  series: ['series', 'series'],
  music: ['album', 'albums'],
  books: ['book', 'books'],
  videos: ['video', 'videos'],
};

async function markedElsewhere(lab: Any, mine: string): Promise<Set<string>> {
  const folders = await lab.items(folder);
  return new Set(
    folders
      .filter(({ from }) => !from.some(({ plugin }) => plugin === mine))
      .filter(({ largest = [] }) => largest.some((row) => row.unused !== undefined))
      .map(({ type }) => type),
  );
}

const lastUse = ({ playedAt = 0, addedAt = 0 }: Title) => Math.max(playedAt, addedAt);

export async function fillShelves(
  lab: Any,
  plugin: string,
  shelves: Shelf[],
): Promise<{ folder: Draft<typeof folder>[]; unused: Draft<typeof unused>[] }> {
  const now = Date.now();
  const months = Number(lab.settings.unplayed);
  const marked = await markedElsewhere(lab, plugin);
  const waste = new Map<FolderType, Title[]>();
  const folders = shelves.map(({ titles, ...shelf }): Draft<typeof folder> => {
    const sorted = titles.filter(({ size }) => size > 0).sort((a, b) => b.size - a.size);
    const counts = wordsOf[shelf.type] !== undefined && titles.some(({ playedAt }) => playedAt !== undefined);
    const isIdle = (title: Title) =>
      counts && !title.playing && lastUse(title) > 0 && lastUse(title) < now - months * MONTH;
    const shown = sorted.filter((title, index) => index < SHOWN || isIdle(title)).slice(0, MOST);
    const chosen = new Set(shown);
    const rest = sorted.filter((title) => !chosen.has(title));
    const idle = marked.has(shelf.type) ? [] : sorted.filter(isIdle);
    const wasted = new Set(idle);
    if (idle.length) waste.set(shelf.type, [...(waste.get(shelf.type) ?? []), ...idle]);
    return {
      ...shelf,
      size: sumOf(sorted.map(({ size }) => size)),
      items: titles.length,
      scannedAt: now,
      largest: [
        ...shown.map((title) => ({
          name: title.name,
          size: title.size,
          usedAt: title.playedAt,
          inUse: title.playing || undefined,
          unused: wasted.has(title) ? `unplayed-${shelf.type}` : undefined,
        })),
        ...(rest.length
          ? [{ name: `${rest.length} more`, size: sumOf(rest.map(({ size }) => size)), items: rest.length }]
          : []),
      ],
    };
  });
  return {
    folder: folders,
    unused: [...waste].map(([type, titles]) => ({
      id: `unplayed-${type}`,
      name: `Unplayed ${wordsOf[type]![1]}`,
      type: 'media' as const,
      size: sumOf(titles.map(({ size }) => size)),
      items: titles.length,
      reason: `Not played in ${many(months, 'month')}`,
      link: shelves.find((shelf) => shelf.type === type)?.link,
    })),
  };
}
