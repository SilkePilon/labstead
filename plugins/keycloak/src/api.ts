import { HostError, HttpError } from '@labstead/sdk';
import type { Any, Row } from '../../_media/api.ts';

const PAGE = 100;
const SECONDS = 20;
const NO_SCOPE = 'The client needs the client scope kc-admin-api';

const realmOf = (lab: Any) => encodeURIComponent(String(lab.config.realm));
export const admin = (lab: Any, path = '') => `/admin/realms/${realmOf(lab)}${path}`;

interface Token {
  access_token: string;
  expires_in: number;
}

export async function signIn(lab: Any) {
  const form = { grant_type: 'client_credentials', client_id: lab.config.client, client_secret: lab.secret('secret') };
  const path = `/realms/${realmOf(lab)}/protocol/openid-connect/token`;
  const token = await lab.post<Token>(path, undefined, { form }).catch((error: unknown) => {
    if (error instanceof HttpError && error.status === 404)
      throw new HostError('input', `There is no realm ${lab.config.realm}`);
    if (error instanceof HttpError && error.status === 401)
      throw new HostError('login', 'The client ID or client secret is wrong');
    throw error;
  });
  return {
    headers: { Authorization: `Bearer ${token.access_token}` },
    ttl: `${Math.max(SECONDS, token.expires_in - SECONDS)}s`,
  };
}

export const tellMissingScope = (error: unknown): never => {
  if (error instanceof HttpError && error.status === 401) throw new HostError('denied', NO_SCOPE);
  throw error;
};

export async function readAll<T = Row>(lab: Any, path: string, query: Record<string, any>, mostPages: number) {
  const all: T[] = [];
  for (let page = 0; page < mostPages; page++) {
    const found = await lab.get<T[]>(admin(lab, path), { query: { ...query, first: page * PAGE, max: PAGE } });
    all.push(...found);
    if (found.length < PAGE) break;
  }
  return all;
}
