import type { FieldInfo, Json, Plugin } from '@labstead/sdk';

export interface RequestSpec {
  get?: string | Record<string, string>;
  post?: string;
  put?: string;
  patch?: string;
  delete?: string;
  query?: Record<string, Json>;
  headers?: Record<string, string>;
  json?: Json;
  form?: Record<string, Json>;
}
export interface ItemSpec {
  from?: string;
  where?: string | string[];
  [field: string]: unknown;
}
export interface CollectSpec extends RequestSpec {
  every: string;
  details?: boolean;
  items: Record<string, ItemSpec>;
}
export interface FileSpec extends Omit<Plugin, 'collect' | 'connect' | 'actions' | 'provides' | 'questions'> {
  kinds?: Record<string, Record<string, unknown> & { fields: Record<string, FieldInfo> }>;
  connect?: Omit<NonNullable<Plugin['connect']>, 'test' | 'session'> & {
    test: RequestSpec & { name?: string; version?: string; about?: string; same?: string };
  };
  collect: Record<string, CollectSpec>;
  actions?: Record<string, RequestSpec & Record<string, unknown>>;
}
