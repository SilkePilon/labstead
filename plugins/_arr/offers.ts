import { HostError } from '@labstead/sdk';
import { type Any, qualityOf, type Row } from './api.ts';
import type { Product } from './product.ts';

const KEY = 'offers';
export interface Offer {
  reason: string;
  guid: string;
  indexer: number;
}
const aboutQuality = /quality|not wanted in profile|cutoff|custom format/i;
const aboutTaste = /quality|not wanted in profile|cutoff|custom format|language|upgrade|larger than|smaller than/i;

export const readOffers = async (lab: Any) => (await lab.keep.get<Record<string, Offer>>(KEY)) ?? {};

export async function keepOffers(lab: Any, still: (id: string) => boolean): Promise<void> {
  const offers = await readOffers(lab);
  const left = Object.entries(offers).filter(([id]) => still(id));
  if (left.length < Object.keys(offers).length) await lab.keep.set(KEY, Object.fromEntries(left));
}
const remember = async (lab: Any, id: string, offer: Offer | undefined) => {
  const { [id]: _old, ...rest } = await readOffers(lab);
  await lab.keep.set(KEY, offer ? { ...rest, [id]: offer } : rest);
};

const releasesOf = (lab: Any, product: Product, id: string) =>
  lab.get<Row[]>(`${product.api}/release`, { query: { [product.piece.id]: id }, timeout: '150s' });
const weigh = (row: Row) => Number(row.qualityWeight ?? 0) * 1e6 + Math.min(Number(row.seeders ?? 1e5), 1e5);
const bestOf = (rows: Row[]) => rows.reduce<Row | undefined>((a, b) => (a && weigh(a) >= weigh(b) ? a : b), undefined);
const grab = (lab: Any, product: Product, { guid, indexerId }: Row) =>
  lab.post(`${product.api}/release`, { guid, indexerId }, { timeout: '60s' });
const second = (rows: Row[]) =>
  bestOf(
    rows.filter(
      ({ approved, downloadAllowed, rejections }) =>
        !approved &&
        downloadAllowed !== false &&
        (rejections ?? []).length > 0 &&
        rejections.every((why: string) => aboutTaste.test(why)),
    ),
  );

const whyOf = ({ quality, rejections }: Row) => {
  const found = qualityOf(quality);
  if (found && rejections.some((why: string) => aboutQuality.test(why))) return `Only ${found} available`;
  return String(rejections[0]).replace(/ \(for .*\)$/, '');
};

export const command = (lab: Any, product: Product, name: string, more: Row = {}) =>
  lab.post(`${product.api}/command`, { name, ...more });

export async function searchFor(lab: Any, product: Product, id: string): Promise<void> {
  lab.step('Asking the indexers');
  let rows: Row[];
  try {
    rows = await releasesOf(lab, product, id);
  } catch (error) {
    if (!(error instanceof HostError) || error.code !== 'timeout') throw error;
    await command(lab, product, product.piece.search, { [product.piece.ids]: [Number(id)] });
    lab.note(`The search continues in ${product.name}`);
    return;
  }
  const best = bestOf(rows.filter(({ approved }) => approved));
  if (best) {
    await grab(lab, product, best);
    await remember(lab, id, undefined);
    lab.note(`Added ${best.title}`);
    return;
  }
  const other = second(rows);
  const reason = other && whyOf(other);
  await remember(lab, id, other && reason ? { guid: other.guid, indexer: other.indexerId, reason } : undefined);
  lab.note(reason ?? 'No release found');
}

export async function acceptOffer(lab: Any, product: Product, id: string): Promise<void> {
  const offer = (await readOffers(lab))[id];
  if (!offer) throw new Error('Search again first. No release is known');
  try {
    await grab(lab, product, { guid: offer.guid, indexerId: offer.indexer });
  } catch (error) {
    if (!(error instanceof HostError) || error.code !== 'missing') throw error;
    const other = second(await releasesOf(lab, product, id));
    if (!other) throw new Error('This release is no longer available');
    await grab(lab, product, other);
  }
  await remember(lab, id, undefined);
}
