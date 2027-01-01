import { address, HostError, HttpError, type LabOf, secret, text } from '@labstead/sdk';

export const fields = {
  address: address({ optional: false, label: 'Address', example: 'http://192.0.2.10:8581' }),
  user: text({ optional: true, label: 'User' }),
  password: secret({ optional: true, label: 'Password' }),
};

export type BridgeLab = LabOf<typeof fields, Record<never, never>>;

export const pageAt = (lab: BridgeLab, path: string) => {
  const place = lab.config.address.trim().replace(/\/+$/, '');
  return `${/^https?:\/\//i.test(place) ? '' : 'http://'}${place}${path}`;
};

interface Login {
  access_token: string;
  expires_in: number | string;
}
const TWO_STEPS = 412;
const MINUTE = 60;

const logIn = (lab: BridgeLab) =>
  lab.config.user
    ? lab.post<Login>('/api/auth/login', { username: lab.config.user, password: lab.secret('password') })
    : lab.post<Login>('/api/auth/noauth');

export async function signIn(lab: BridgeLab) {
  const { access_token, expires_in } = await logIn(lab).catch((error: unknown) => {
    if (error instanceof HttpError && error.status === TWO_STEPS)
      throw new HostError('login', 'This user has two-step login. Create a user without it');
    if (error instanceof HttpError && error.status === 403) throw new HostError('login');
    throw error;
  });
  const minutes = Math.max(5, Math.floor(Number(expires_in) / MINUTE) - 5);
  return { headers: { Authorization: `Bearer ${access_token}` }, ttl: `${minutes}m` };
}
