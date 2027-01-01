import { address, HostError, type LabOf, secret, text } from '@labstead/sdk';

export const fields = {
  address: address({ optional: false, label: 'Address', example: 'http://192.0.2.10:81' }),
  user: text({ optional: false, label: 'Email', example: 'alex@example.com' }),
  password: secret({ optional: false, label: 'Password' }),
};
export type ProxyLab = LabOf<typeof fields, Record<never, never>>;

interface Token {
  token?: string;
  requires_2fa?: boolean;
  requiresTotp?: boolean;
  expires?: string;
}
type Right = 'hidden' | 'view' | 'manage';
export interface Me {
  roles?: string[];
  permissions?: Record<string, Right | string> | null;
}

const TTL = '12h';
const refused = new Set(['login', 'denied', 'input']);

export async function signIn(lab: ProxyLab) {
  const answer = await lab
    .post<Token>('/api/tokens', { identity: lab.config.user, secret: lab.secret('password') })
    .catch((error: unknown) => {
      if (error instanceof HostError && refused.has(error.code))
        throw new HostError('login', 'The email or the password is wrong');
      throw error;
    });
  if (answer?.requires_2fa || answer?.requiresTotp)
    throw new HostError('login', 'This user signs in with two factors. Add a user without it that may only look');
  if (!answer?.expires) throw new Error('There is no Nginx Proxy Manager at this address');
  return { ...(answer.token ? { headers: { Authorization: `Bearer ${answer.token}` } } : {}), ttl: TTL };
}

export const readMe = (lab: ProxyLab) => lab.get<Me>('/api/users/me', { query: { expand: 'permissions' } });
export const mayChange = ({ roles, permissions }: Me, what: string) =>
  Boolean(roles?.includes('admin')) || permissions?.[what] === 'manage';

export async function listOf<T>(lab: ProxyLab, name: string, expand?: string): Promise<T[]> {
  const list = await lab.get<T[]>(`/api/nginx/${name}`, { query: { expand } }).catch((error: unknown) => {
    if (error instanceof HostError && error.code === 'denied') return [];
    throw error;
  });
  if (!Array.isArray(list)) throw new Error(`The list ${name} is not complete`);
  return list;
}

export const linkOf = ({ config }: ProxyLab, path: string) =>
  new URL(path, `${config.address.replace(/\/+$/, '')}/`).href;
