import type { Any } from '../../_media/api.ts';
import { type Attempt, countAttempts } from '../../_signin/tally.ts';
import { readPage } from './api.ts';

const MOST_PAGES = 10;
const signIns = { event: ['SIGN_IN', 'TOKEN_SIGN_IN', 'REMOTE_SIGN_IN'] };

interface Entry {
  id: string;
  createdAt: string;
  ipAddress?: string;
  username?: string;
}

async function readAttempts(lab: Any, since: number | undefined): Promise<Attempt[]> {
  const all: Attempt[] = [];
  const most = since === undefined ? 1 : MOST_PAGES;
  for (let page = 1; page <= most; page++) {
    const { data, pagination } = await readPage<Entry>(lab, 'log', { page, filters: signIns });
    const found = data.map(({ id, createdAt, ipAddress, username }) => {
      return { id, at: Date.parse(createdAt), ok: true, user: username, address: ipAddress };
    });
    all.push(...found);
    if (page >= pagination.totalPages || found.some(({ at }) => at < (since ?? 0))) break;
  }
  return all;
}

export async function readSignIns(lab: Any) {
  const { signIns: total } = await countAttempts(
    lab,
    (since) => readAttempts(lab, since),
    async () => {
      const { pagination } = await readPage(lab, 'log', { limit: 1, filters: signIns });
      return { signIns: pagination.totalItems, failures: 0 };
    },
  );
  return total;
}

export async function readUsers(lab: Any): Promise<number> {
  return (await readPage(lab, 'users', { limit: 1, filters: { disabled: ['false'] } })).pagination.totalItems;
}

interface App {
  launchURL?: string | null;
  callbackURLs?: string[];
}
const placeOf = (address: string | null | undefined) =>
  address && /^https?:\/\/[^*]+$/.test(address) ? new URL(address).host.toLowerCase() : undefined;

export async function readApps(lab: Any) {
  const { data, pagination } = await readPage<App>(lab, 'apps');
  const hosts = data.map(({ launchURL, callbackURLs = [] }) => placeOf(launchURL) ?? placeOf(callbackURLs[0]));
  return { apps: pagination.totalItems, hosts: [...new Set(hosts)].filter((host) => host !== undefined) };
}
