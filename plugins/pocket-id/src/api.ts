import { HttpError, type HttpError as Refused } from '@labstead/sdk';
import type { Any } from '../../_media/api.ts';

export interface Page<T> {
  data: T[];
  pagination: { totalItems: number; totalPages: number };
}
interface Paths {
  users: string;
  apps: string;
  log: string;
}

const PAGE = 100;
const paths: Paths = { users: '/api/admin/users', apps: '/api/admin/clients', log: '/api/admin/audit-logs' };
const before3: Paths = { users: '/api/users', apps: '/api/oidc/clients', log: '/api/audit-logs/all' };
let known: Paths | undefined;

export const isBefore3 = () => known === before3;
const isMissing = (error: unknown): error is Refused => error instanceof HttpError && error.status === 404;

export async function readPage<T>(
  lab: Any,
  name: keyof Paths,
  { page = 1, limit = PAGE, filters = {} }: { page?: number; limit?: number; filters?: Record<string, string[]> } = {},
): Promise<Page<T>> {
  const query = {
    'pagination[page]': page,
    'pagination[limit]': limit,
    'sort[column]': name === 'log' ? 'createdAt' : name === 'apps' ? 'name' : 'username',
    'sort[direction]': name === 'log' ? 'desc' : 'asc',
    ...Object.fromEntries(Object.entries(filters).map(([field, values]) => [`filters[${field}]`, values])),
  };
  if (known) return lab.get(known[name], { query });
  try {
    const found = await lab.get<Page<T>>(paths[name], { query });
    known = paths;
    return found;
  } catch (error) {
    if (!isMissing(error)) throw error;
    const found = await lab.get<Page<T>>(before3[name], { query });
    known = before3;
    return found;
  }
}

export const userPath = (id: string) => `${paths.users}/${encodeURIComponent(id)}`;
