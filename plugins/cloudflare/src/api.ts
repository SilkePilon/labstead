import { HostError, type LabOf, secret } from '@labstead/sdk';

export const fields = { token: secret({ optional: false, label: 'API token' }) };
export type CloudLab = LabOf<typeof fields, Record<never, never>>;

interface Page<T> {
  result: T[] | null;
  result_info?: { page?: number; total_pages?: number };
}
export interface Zone {
  id: string;
  name: string;
  status?: string;
  account?: { id: string };
}

export const API = 'https://api.cloudflare.com/client/v4';
const MOST_PAGES = 40;
const refused = new Set(['login', 'denied', 'input']);

export async function listOf<T>(
  lab: CloudLab,
  path: string,
  query: Record<string, string | number> = {},
): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; page <= MOST_PAGES; page++) {
    const answer = await lab.get<Page<T>>(`${API}${path}`, { query: { ...query, page } });
    if (!Array.isArray(answer?.result)) throw new Error('Cloudflare gave an answer that is not complete');
    all.push(...answer.result);
    if (page >= (answer.result_info?.total_pages ?? 1)) break;
  }
  return all;
}

export const unlessRefused = async <T>(work: Promise<T>): Promise<T | undefined> =>
  work.catch((error: unknown) => {
    if (error instanceof HostError && refused.has(error.code)) return undefined;
    throw error;
  });

export const readZones = (lab: CloudLab) => listOf<Zone>(lab, '/zones', { per_page: 50 });
export async function readAccounts(lab: CloudLab, zones: Zone[]): Promise<string[]> {
  const named = (await unlessRefused(listOf<{ id: string }>(lab, '/accounts', { per_page: 50 }))) ?? [];
  return [...new Set([...named.map(({ id }) => id), ...zones.flatMap(({ account }) => account?.id ?? [])])].sort();
}

export async function test(lab: CloudLab) {
  const zones = await readZones(lab).catch((error: unknown) => {
    if (error instanceof HostError && refused.has(error.code))
      throw new HostError('login', 'The token is wrong, has ended or may not read domains');
    throw error;
  });
  const accounts = await readAccounts(lab, zones);
  return {
    name: 'Cloudflare',
    about: `${zones.length} ${zones.length === 1 ? 'domain' : 'domains'}`,
    same: accounts.join(' ') || undefined,
  };
}
