import type { Any, Row } from '../../_media/api.ts';

export interface System {
  id: string;
  name: string;
  status: 'up' | 'down' | 'paused' | 'pending';
  host?: string;
  info?: { u?: number; cpu?: number; v?: string; h?: string; t?: number; m?: string; k?: string };
}
export interface Details {
  system: string;
  hostname?: string;
  os_name?: string;
  kernel?: string;
  cpu?: string;
  arch?: string;
  threads?: number;
  memory?: number;
}
export interface Stats {
  cpu?: number;
  la?: [number, number, number];
  m?: number;
  mu?: number;
  mem?: [total: number, used: number, cache: number, arc: number];
  s?: number;
  su?: number;
  swap?: [total: number, used: number];
  d?: number;
  du?: number;
  efs?: Record<string, { d: number; du: number }>;
  b?: [sent: number, received: number];
  t?: Record<string, number>;
  f?: Record<string, number>;
  g?: Record<string, { u?: number }>;
  cpus?: number[];
}
export interface Measurement {
  system: string;
  created: string;
  stats: Stats;
}

const PAGE = 500;
const MOST_PAGES = 10;

export async function readRecords<T>(lab: Any, collection: string, query: Row = {}): Promise<T[]> {
  const found: T[] = [];
  for (let page = 1; page <= MOST_PAGES; page++) {
    const { items } = await lab.get<{ items?: T[] }>(`/api/collections/${collection}/records`, {
      query: { perPage: PAGE, skipTotal: 1, page, ...query },
    });
    if (!Array.isArray(items)) throw new Error('There is no Beszel at this address');
    found.push(...items);
    if (items.length < PAGE) break;
  }
  return found;
}

export const stamp = (time: number) => new Date(time).toISOString().replace('T', ' ');
export const quoted = (text: string) => `"${text.replace(/[^\w-]/g, '')}"`;
