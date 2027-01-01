import { address, HostError, type LabOf, secret } from '@labstead/sdk';
import type { Row } from '../../_arr/api.ts';

export const fields = {
  address: address({ optional: false, label: 'Address', example: 'https://192.0.2.1' }),
  key: secret({ optional: false, label: 'API key' }),
};
export type SenseLab = LabOf<typeof fields, Record<never, never>>;

export async function read<T = Row>(lab: SenseLab, path: string): Promise<T> {
  const answer = await lab.get<{ data?: T }>(`/api/v2/${path}`).catch((error: unknown) => {
    if (error instanceof HostError && error.code === 'missing')
      throw new HostError('missing', 'pfSense has no REST API package, or version 1 of it');
    throw error;
  });
  if (answer?.data === undefined) throw new Error('There is no pfSense with the REST API package at this address');
  return answer.data;
}

const AGAIN = 60 * 60_000;
const closed = new Map<string, number>();
export async function rowsOf(lab: SenseLab, path: string): Promise<Row[]> {
  if ((closed.get(path) ?? 0) > Date.now()) return [];
  const rows = await read<Row[]>(lab, path).catch((error: unknown) => {
    if (!(error instanceof HostError) || !['denied', 'missing'].includes(error.code)) throw error;
    closed.set(path, Date.now() + AGAIN);
    return [];
  });
  return Array.isArray(rows) ? rows : [];
}

const CARDS_AGE = 25_000;
let cards: { at: number; list: Promise<Row[]> } | undefined;
export function cardsOf(lab: SenseLab): Promise<Row[]> {
  if (!cards || Date.now() - cards.at > CARDS_AGE) cards = { at: Date.now(), list: rowsOf(lab, 'status/interfaces') };
  return cards.list;
}
export const isOutside = ({ gateway, gatewayv6 }: Row) => Boolean(gateway || gatewayv6);
