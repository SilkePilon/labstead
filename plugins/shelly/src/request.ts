import { type Answer, HostError, HttpError } from '@labstead/sdk';
import type { ShellyLab } from './options.ts';

interface Challenge {
  realm: string;
  nonce: string;
  count: number;
}
const PATIENCE = '6s';
const challenges = new Map<string, Challenge>();
const basics = new Map<string, string>();

const partOf = (header: string, name: string) => new RegExp(`${name}="?([^",]+)"?`, 'i').exec(header)?.[1];

async function digest(lab: ShellyLab, challenge: Challenge, path: string): Promise<string> {
  const { realm, nonce } = challenge;
  const count = (++challenge.count).toString(16).padStart(8, '0');
  const own = crypto.randomUUID().replaceAll('-', '');
  const user = 'admin';
  const first = await lab.hash('sha256', `${user}:${realm}:${lab.secret('password')}`);
  const second = await lab.hash('sha256', `GET:${path}`);
  const response = await lab.hash('sha256', `${first}:${nonce}:${count}:${own}:auth:${second}`);
  return `Digest username="${user}", realm="${realm}", nonce="${nonce}", uri="${path}", algorithm=SHA-256, qop=auth, nc=${count}, cnonce="${own}", response="${response}"`;
}

async function authorize(lab: ShellyLab, place: string, path: string, asked: string): Promise<string | undefined> {
  if (/^basic/i.test(asked)) {
    const login = `Basic ${btoa(`${lab.config.user}:${lab.secret('password')}`)}`;
    basics.set(place, login);
    return login;
  }
  const [realm, nonce] = [partOf(asked, 'realm'), partOf(asked, 'nonce')];
  if (!realm || !nonce) return undefined;
  const challenge = { realm, nonce, count: 0 };
  challenges.set(place, challenge);
  return digest(lab, challenge, path);
}

const fetchFrom = (lab: ShellyLab, place: string, path: string, authorization?: string): Promise<Answer> =>
  lab.fetch(`${place}${path}`, {
    timeout: PATIENCE,
    ...(authorization ? { headers: { Authorization: authorization } } : {}),
  });

export async function ask<T>(lab: ShellyLab, place: string, path: string): Promise<T> {
  const challenge = challenges.get(place);
  let answer = await fetchFrom(lab, place, path, challenge ? await digest(lab, challenge, path) : basics.get(place));
  if (answer.status === 401) {
    const authorization = await authorize(lab, place, path, answer.headers['www-authenticate'] ?? '');
    if (authorization) answer = await fetchFrom(lab, place, path, authorization);
  }
  if (answer.status === 401) {
    challenges.delete(place);
    basics.delete(place);
    throw new HostError('login', 'The password of this Shelly is wrong');
  }
  if (!answer.ok) throw new HttpError(answer.status, await answer.text());
  return answer.json<T>();
}

export const callOf = (method: string, params: Record<string, unknown> = {}) => {
  const query = Object.entries(params).map(
    ([name, value]) =>
      `${name}=${encodeURIComponent(typeof value === 'object' ? JSON.stringify(value) : String(value))}`,
  );
  return `/rpc/${method}${query.length > 0 ? `?${query.join('&')}` : ''}`;
};
