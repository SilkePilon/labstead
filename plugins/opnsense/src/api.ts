import { address, HostError, type LabOf, secret } from '@labstead/sdk';
import type { Row } from '../../_arr/api.ts';

export const fields = {
  address: address({ optional: false, label: 'Address', example: 'https://192.0.2.1' }),
  key: secret({ optional: false, label: 'Key' }),
  secret: secret({ optional: false, label: 'Secret' }),
};
export type SenseLab = LabOf<typeof fields, Record<never, never>>;

export async function read<T = Row>(lab: SenseLab, path: string, query?: Record<string, string>): Promise<T> {
  const answer = await lab.get<T>(`/api/${path}`, { query });
  if (typeof answer !== 'object' || answer === null) throw new Error('There is no OPNsense at this address');
  return answer;
}

const units: Record<string, number> = { k: 1024, m: 1024 ** 2, g: 1024 ** 3, t: 1024 ** 4 };
export const bytesOf = (text: unknown) => {
  const parts = [...String(text ?? '').matchAll(/([\d.]+)\s*([kmgt])/gi)];
  return parts.length
    ? Math.round(parts.reduce((sum, [, number, unit]) => sum + Number(number) * units[unit!.toLowerCase()]!, 0))
    : undefined;
};

const AGAIN = 60 * 60_000;
const closed = new Map<string, number>();
export async function readIfAllowed<T = Row>(lab: SenseLab, path: string): Promise<T | undefined> {
  if ((closed.get(path) ?? 0) > Date.now()) return undefined;
  return read<T>(lab, path).catch((error: unknown) => {
    if (!(error instanceof HostError) || !['denied', 'missing'].includes(error.code)) throw error;
    closed.set(path, Date.now() + AGAIN);
    return undefined;
  });
}
export const rowsOf = async (lab: SenseLab, path: string): Promise<Row[]> =>
  (await readIfAllowed<{ rows?: Row[] }>(lab, path))?.rows ?? [];

export const mayUse = (lab: SenseLab, path: string) =>
  lab.fetch(`/api/${path}`).then(({ status }) => status !== 401 && status !== 403);

export interface Card {
  id: string;
  name: string;
  device: string;
  mac?: string;
  ips: string[];
  isOutside: boolean;
}
const CARDS_AGE = 5 * 60_000;
let cards: { at: number; list: Card[] } | undefined;
export async function cardsOf(lab: SenseLab): Promise<Card[]> {
  if (cards && Date.now() - cards.at < CARDS_AGE) return cards.list;
  const list = (await rowsOf(lab, 'interfaces/overview/interfaces_info'))
    .filter(({ identifier, device }) => identifier && !/^lo\d/.test(device))
    .map((row) => ({
      id: String(row.identifier),
      name: String(row.description),
      device: String(row.device),
      mac: row.macaddr && row.macaddr !== '00:00:00:00:00:00' ? String(row.macaddr) : undefined,
      ips: [...(row.ipv4 ?? []), ...(row.ipv6 ?? [])].map(({ ipaddr }: Row) => String(ipaddr).replace(/\/\d+$/, '')),
      isOutside: (row.gateways ?? []).length > 0,
    }));
  cards = { at: Date.now(), list };
  return list;
}
