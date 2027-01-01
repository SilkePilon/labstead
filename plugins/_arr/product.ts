import type { Draft, Finds, folder, stat } from '@labstead/sdk';
import type { Row } from './api.ts';

export interface Holder {
  id: number;
  name: string;
  size: number;
  path: string;
  root?: string;
  touchedAt?: number;
  counts: number[];
}

export interface Product {
  popular: number;
  id: string;
  name: string;
  what: string;
  about: string;
  api: '/api/v3' | '/api/v1';
  images: string[];
  charts?: string[];
  port: number;
  env: string;
  docs: string;
  type: 'series' | 'movie' | 'music' | 'book' | 'other';
  only?: { major: string; why: string };
  folder: { type: Draft<typeof folder>['type']; name: string; one: string; more: string };
  holder: {
    key: string;
    id: string;
    ids: string;
    list: string;
    unknown: string;
    nameOf: (row: Row) => string;
    countsOf: (row: Row) => number[];
    removeOne?: boolean;
  };
  piece: {
    key: string;
    id: string;
    ids: string;
    monitor: string;
    search: string;
    searchAll: string;
    more: string;
    textOf: (piece: Row, holder: Row) => { name: string; note?: string };
    manyOf: (pieces: Row[]) => string | undefined;
    pageOf: (piece: Row, holder: Row) => string;
    dateOf: (piece: Row) => number | undefined;
    datesOf: (piece: Row) => { at: number; allDay: boolean; note?: string }[];
  };
  stats: (holders: Holder[]) => Draft<typeof stat>[];
  importOf: (candidate: Row, rows: Row[]) => Row | undefined;
}

export const findsOf = ({
  images,
  charts,
  port,
  env,
  name,
}: Pick<Product, 'images' | 'charts' | 'port' | 'env' | 'name'>): Finds => ({
  images,
  ...(charts ? { charts } : {}),
  port,
  probe: { path: '/login', contains: `<title>Login - ${name}` },
  unlock: [
    { field: 'key', env: `${env}__AUTH__APIKEY` },
    { field: 'key', file: '/config/config.xml', pattern: '<ApiKey>([^<]+)</ApiKey>' },
  ],
});
