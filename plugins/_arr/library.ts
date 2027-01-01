import { type Draft, folder, type stat, type unused } from '@labstead/sdk';
import { type Any, DAY, many, plainName, type Row, timeOf } from './api.ts';
import { readEntries } from './entries.ts';
import type { Holder, Product } from './product.ts';

const SHOWN = 100;
export const WASTE = 'unplayed';

const parentOf = (path: string) => path.replace(/[\\/]+$/, '').replace(/[\\/][^\\/]*$/, '') || '/';
const baseOf = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

const readLibrary = (lab: Any, product: Product): Promise<Holder[]> =>
  readEntries(lab, `${product.api}${product.holder.list}`, (row: Row) => ({
    id: row.id,
    name: product.holder.nameOf(row),
    size: Number(row.statistics?.sizeOnDisk ?? row.sizeOnDisk ?? 0),
    path: String(row.path ?? ''),
    root: row.rootFolderPath ? String(row.rootFolderPath).replace(/(.)[\\/]+$/, '$1') : undefined,
    touchedAt: Math.max(
      0,
      ...[row.added, row.previousAiring, row.movieFile?.dateAdded].map((text) => timeOf(text) ?? 0),
    ),
    counts: product.holder.countsOf(row),
  }));

async function playedOf(lab: Any, product: Product): Promise<Map<string, { at?: number; inUse?: boolean }>> {
  const folders = await lab.items(folder);
  const rows = folders
    .filter(({ type, from }) => type === product.folder.type && !from.some(({ plugin }) => plugin === product.id))
    .flatMap(({ largest = [] }) => largest);
  if (!rows.some(({ usedAt }) => usedAt !== undefined)) return new Map();
  return new Map(
    rows
      .filter(({ items }) => items === undefined)
      .map(({ name, usedAt, inUse }) => [plainName(name), { at: usedAt, inUse }]),
  );
}

const isIdle = (one: Holder, played: Map<string, { at?: number; inUse?: boolean }>, before: number) => {
  const known = played.get(plainName(one.name));
  return Boolean(known && !known.inUse && one.size > 0 && Math.max(known.at ?? 0, one.touchedAt ?? 0) < before);
};
const beforeOf = (lab: Any) => Date.now() - Number(lab.settings.unplayed) * 30 * DAY;

export async function collectLibrary(
  lab: Any,
  product: Product,
  link: string,
): Promise<{ stat: Draft<typeof stat>[]; folder: Draft<typeof folder>[]; unused: Draft<typeof unused>[] }> {
  const [list, played] = await Promise.all([readLibrary(lab, product), playedOf(lab, product)]);
  const before = beforeOf(lab);
  const idle = new Set(list.filter((one) => isIdle(one, played, before)).map(({ id }) => id));
  const roots = Map.groupBy(
    list.filter(({ path }) => path),
    (one) => one.root ?? parentOf(one.path),
  );
  const folders = [...roots].map(([path, found]): Draft<typeof folder> => {
    const sorted = found.filter(({ size }) => size > 0).sort((a, b) => b.size - a.size);
    const shown = sorted.filter((one, index) => index < SHOWN || idle.has(one.id)).slice(0, SHOWN * 2);
    const rest = sorted.filter((one) => !shown.includes(one));
    return {
      id: path,
      name: roots.size > 1 ? `${product.folder.name} in ${baseOf(path)}` : product.folder.name,
      link,
      type: product.folder.type,
      path,
      size: sorted.reduce((sum, { size }) => sum + size, 0),
      items: found.length,
      scannedAt: Date.now(),
      largest: [
        ...shown.map(({ id, name, size }) => {
          const used = played.get(plainName(name));
          return { name, size, usedAt: used?.at, inUse: used?.inUse, unused: idle.has(id) ? WASTE : undefined };
        }),
        ...(rest.length
          ? [{ name: `${rest.length} more`, size: rest.reduce((sum, { size }) => sum + size, 0), items: rest.length }]
          : []),
      ],
    };
  });
  const waste = list.filter(({ id }) => idle.has(id));
  await lab.keep.set(
    WASTE,
    waste.map(({ id }) => id),
  );
  return {
    stat: product.stats(list),
    folder: folders,
    unused: waste.length
      ? [
          {
            id: WASTE,
            name: `Unplayed ${product.folder.more}`,
            link,
            type: 'media',
            size: waste.reduce((sum, { size }) => sum + size, 0),
            items: waste.length,
            reason: `Not played in ${many(Number(lab.settings.unplayed), 'month')}`,
            returns: true,
          },
        ]
      : [],
  };
}

export async function removeUnplayed(lab: Any, product: Product): Promise<void> {
  const shown = new Set((await lab.keep.get<number[]>(WASTE)) ?? []);
  const [list, played] = await Promise.all([readLibrary(lab, product), playedOf(lab, product)]);
  const before = beforeOf(lab);
  const ids = list.filter((one) => shown.has(one.id) && isIdle(one, played, before)).map(({ id }) => id);
  if (!ids.length) throw new Error('Everything was played in the meantime');
  const { list: path, ids: key, removeOne } = product.holder;
  if (removeOne) {
    for (const [done, id] of ids.entries()) {
      lab.step(`Deleting ${done + 1} of ${ids.length}`, done / ids.length);
      await lab.delete(`${product.api}${path}/${id}`, { query: { deleteFiles: true } });
    }
  } else {
    await lab.delete(`${product.api}${path}/editor`, { json: { [key]: ids, deleteFiles: true }, timeout: '5m' });
  }
  lab.note(`Deleted ${many(ids.length, product.folder.one, product.folder.more)}`);
}
