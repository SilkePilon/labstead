import { address, HostError, HttpError, type LabOf, secret, text } from '@labstead/sdk';

export const fields = {
  address: address({ optional: false, label: 'Address', example: 'http://192.0.2.10:1880' }),
  user: text({ optional: true, label: 'User' }),
  password: secret({ optional: true, label: 'Password' }),
};

export type FlowLab = LabOf<typeof fields, Record<never, never>>;

export const pageAt = (lab: FlowLab, path: string) => {
  const place = lab.config.address.trim().replace(/\/+$/, '');
  return `${/^https?:\/\//i.test(place) ? '' : 'http://'}${place}${path}`;
};

const HOUR = 3600;
const DAY = 24 * HOUR;
let token: string | undefined;
export const tokenNow = () => token;

export async function signIn(lab: FlowLab) {
  token = undefined;
  if (!lab.config.user) return {};
  const { type } = await lab.get<{ type?: string }>('/auth/login');
  if (!type) return {};
  const answer = await lab
    .post<{ access_token: string; expires_in?: number }>('/auth/token', {
      client_id: 'node-red-admin',
      grant_type: 'password',
      scope: '',
      username: lab.config.user,
      password: lab.secret('password'),
    })
    .catch((error: unknown) => {
      if (error instanceof HttpError && error.status === 403) throw new HostError('login');
      throw error;
    });
  token = answer.access_token;
  const hours = Math.max(1, Math.floor((answer.expires_in ?? DAY) / HOUR) - 1);
  return { headers: { Authorization: `Bearer ${token}` }, ttl: `${hours}h` };
}
