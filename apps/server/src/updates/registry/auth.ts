import type { Clock } from '../clock.ts';
import type { Asked, Gate, Reply } from './gate.ts';
import { Refused } from './gate.ts';

export interface Login {
  user: string;
  password: string;
  plain?: boolean;
}
export type Logins = (host: string) => Login | undefined;

export const challengeOf = (header: string | null) => {
  const [, scheme = '', rest = ''] = /^\s*(\w+)\s*(.*)$/s.exec(header ?? '') ?? [];
  const values = Object.fromEntries([...rest.matchAll(/(\w+)="([^"]*)"/g)].map(([, key, value]) => [key!, value!]));
  return { scheme: scheme.toLowerCase(), realm: values.realm, service: values.service, scope: values.scope };
};

const basic = ({ user, password }: Login) => `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;

interface Pass {
  header: string;
  until: number;
}

export const createAuth = (gate: Gate, logins: Logins, clock: Clock) => {
  const passes = new Map<string, Pass>();

  const token = async (realm: string, service: string | undefined, scope: string, login?: Login): Promise<Pass> => {
    const url = new URL(realm);
    if (service) url.searchParams.set('service', service);
    url.searchParams.set('scope', scope);
    const reply = await gate.ask(url.href, { headers: login ? { authorization: basic(login) } : {} });
    const {
      token: short,
      access_token,
      expires_in = 60,
    } = reply.json<{ token?: string; access_token?: string; expires_in?: number }>();
    return { header: `Bearer ${short ?? access_token}`, until: clock.now() + Math.max(30, expires_in - 15) * 1000 };
  };

  return async (host: string, path: string, url: string, options: Asked = {}): Promise<Reply> => {
    const key = `${host}/${path}`;
    const ask = (pass?: Pass) =>
      gate.ask(url, {
        ...options,
        headers: { ...options.headers, ...(pass && { authorization: pass.header }) },
        ok: [...(options.ok ?? []), 401],
      });
    const kept = passes.get(key);
    const first = await ask(kept && kept.until > clock.now() ? kept : undefined);
    if (first.status !== 401) return first;
    const { scheme, realm, service, scope } = challengeOf(first.headers.get('www-authenticate'));
    const own = logins(host);
    const login = own && (own.plain || !url.startsWith('http:')) ? own : undefined;
    if (scheme === 'basic' && login) passes.set(key, { header: basic(login), until: Number.POSITIVE_INFINITY });
    else if (scheme === 'bearer' && realm)
      passes.set(
        key,
        await token(realm, service, scope?.startsWith('repository:') ? scope : `repository:${path}:pull`, login),
      );
    else throw new Refused(401, url);
    const second = await ask(passes.get(key));
    if (second.status === 401) {
      passes.delete(key);
      throw new Refused(401, url);
    }
    return second;
  };
};
export type Ask = ReturnType<typeof createAuth>;
