import { HostError, HttpError } from '@labstead/sdk';
import type { Any, Row } from '../_media/api.ts';

const WRONG = 'The user name or password is wrong';
const unescaped = (text: string) =>
  text.replaceAll('&#34;', '"').replaceAll('&#39;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&');

const explain = (error: unknown): never => {
  if (error instanceof HttpError) {
    if (error.status === 401) throw new HostError('login', WRONG);
    if (error.status === 429) throw new HostError('limit', 'Calibre-Web allows 3 sign-ins per minute');
    if (error.status === 403) throw new HostError('denied', 'Signing in with a password is off');
  }
  throw error;
};

const passwordOf = (lab: Any) => ({ username: String(lab.config.user), password: lab.secret('password') });

export const hasApi = (lab: Any): Promise<string | undefined> =>
  lab
    .get<Row | string>('/api/v1/auth/csrf', { ok: [401, 404] })
    .then((answer) => (typeof answer === 'object' ? answer?.csrf_token : undefined));

async function signInToPage(lab: Any) {
  const page = String(await lab.get<string>('/login'));
  const token = /name="csrf_token" value="([^"]+)"/.exec(page)?.[1];
  if (!token) throw new HostError('answer', 'There is no Calibre-Web at this address');
  const form = { csrf_token: unescaped(token), ...passwordOf(lab) };
  const answer = String(await lab.post<string>('/login', undefined, { form }).catch(explain));
  if (/type="password"/.test(answer)) throw new HostError('login', WRONG);
}

export async function signIn(lab: Any) {
  const token = await hasApi(lab);
  if (!token) return signInToPage(lab);
  await lab.post('/api/v1/auth/login', passwordOf(lab), { headers: { 'X-CSRFToken': token } }).catch(explain);
}
