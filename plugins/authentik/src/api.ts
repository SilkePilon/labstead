import type { Any, Row } from '../../_media/api.ts';

const PAGE = 100;
const MOST_PAGES = 20;

export interface Person {
  pk: number;
  username: string;
  type?: string;
}

interface Page<T> {
  pagination: { next: number; count: number };
  results: T[];
}

export const api = (path: string) => `/api/v3/${path}`;

export async function readAll<T = Row>(lab: Any, path: string, query: Record<string, string | boolean> = {}) {
  const all: T[] = [];
  for (let page = 1; page > 0 && page <= MOST_PAGES; ) {
    const { results, pagination } = await lab.get<Page<T>>(api(path), {
      query: { ...query, page, page_size: PAGE },
    });
    all.push(...results);
    page = pagination.next;
  }
  return all;
}

export const countOf = async (lab: Any, path: string, query: Record<string, string | boolean> = {}) =>
  (await lab.get<Page<Row>>(api(path), { query: { ...query, page_size: 1 } })).pagination.count;
