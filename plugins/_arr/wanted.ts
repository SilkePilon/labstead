import type { Draft, missing, release, stat } from '@labstead/sdk';
import { type Any, cap, DAY, qualityOf, type Row, timeOf } from './api.ts';
import type { Offer } from './offers.ts';
import type { Product } from './product.ts';
import { partsOf } from './queue.ts';

const MOST = 50;
const AHEAD = 60 * DAY;

const fileOf = (row: Row, key: string): Row | undefined => row[`${key}File`];
const listed = async (lab: Any, product: Product, list: 'missing' | 'cutoff') => {
  const { holder, piece } = product;
  return await lab.get<{ records: Row[]; totalRecords: number }>(`${product.api}/wanted/${list}`, {
    query: {
      page: 1,
      pageSize: MOST,
      monitored: true,
      [`include${cap(holder.key)}`]: true,
      ...(list === 'cutoff' ? { [`include${cap(piece.key)}File`]: true } : {}),
    },
  });
};

export async function collectWanted(
  lab: Any,
  product: Product,
  offers: Record<string, Offer>,
  link: (path: string) => string,
): Promise<{ missing: Draft<typeof missing>[]; stat: Draft<typeof stat>[] }> {
  const [gone, low] = await Promise.all([listed(lab, product, 'missing'), listed(lab, product, 'cutoff')]);
  const itemOf = (row: Row, reason: string | undefined): Draft<typeof missing> => {
    const { holder, piece } = partsOf(product, { ...row, [product.piece.key]: row });
    const id = String(row.id);
    return {
      id,
      ...product.piece.textOf(piece!, holder ?? row),
      link: link(product.piece.pageOf(piece!, holder ?? row)),
      type: product.type,
      reason: offers[id]?.reason ?? reason,
      releasedAt: product.piece.dateOf(piece!),
      searchedAt: timeOf(row.lastSearchTime),
      cannot: offers[id] ? [] : ['accept'],
    };
  };
  const taken = new Set(gone.records.map(({ id }) => id));
  return {
    missing: [
      ...gone.records.map((row) => itemOf(row, undefined)),
      ...low.records
        .filter(({ id }) => !taken.has(id))
        .map((row) => {
          const quality = qualityOf(fileOf(row, product.piece.key)?.quality);
          return itemOf(row, quality ? `Only ${quality} in the library` : 'Better quality wanted');
        }),
    ],
    stat: [
      { id: 'missing', name: `Missing ${product.piece.more}`, value: gone.totalRecords, unit: 'missing', order: 9 },
    ],
  };
}

export async function collectCalendar(
  lab: Any,
  product: Product,
  link: (path: string) => string,
): Promise<Draft<typeof release>[]> {
  const from = Date.now() - DAY;
  const to = Date.now() + AHEAD;
  const rows = await lab.get<Row[]>(`${product.api}/calendar`, {
    query: {
      start: new Date(from).toISOString(),
      end: new Date(to).toISOString(),
      unmonitored: false,
      [`include${cap(product.holder.key)}`]: true,
    },
  });
  return rows.flatMap((row) => {
    const { holder } = partsOf(product, { ...row, [product.piece.key]: row });
    const text = product.piece.textOf(row, holder ?? row);
    const date = product.piece.datesOf(row).find(({ at }) => at >= from && at <= to);
    if (!date) return [];
    return {
      id: String(row.id),
      name: text.name,
      note: date.note ?? text.note,
      link: link(product.piece.pageOf(row, holder ?? row)),
      type: product.type,
      releasedAt: date.at,
      allDay: date.allDay,
      wanted: row.monitored !== false,
      available: Boolean(row.hasFile) || Number(row.statistics?.percentOfTracks ?? 0) >= 100,
      cannot: row.monitored === false ? ['skip'] : ['want'],
    };
  });
}
