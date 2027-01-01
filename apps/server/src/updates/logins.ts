import type { Core } from '../core.ts';
import type { Logins } from './registry/auth.ts';
import { HUB } from './registry/ref.ts';

const hostOf = (address: string | undefined) => {
  const text = address?.trim().replace(/\/+$/, '');
  if (!text) return undefined;
  const url = /^https?:\/\//.test(text) ? text : `https://${text}`;
  return URL.canParse(url) ? new URL(url).host : undefined;
};
const hubHosts = new Set(['docker.io', 'hub.docker.com', 'index.docker.io', 'registry-1.docker.io']);

export const createLogins = (core: Core): { registry: Logins; token(host: string): string | undefined } => {
  const token = (host: string) => {
    for (const { connection, plugin } of core.plugins.providers('git')) {
      const found = core.plugins.connection(connection);
      const reach = core.plugins.loaded(plugin)?.entry.reach ?? [];
      const own = Object.values(found?.fields ?? {}).some((value) => hostOf(value) === host);
      const fits = own || (host === 'github.com' && reach.some((one) => one.includes('api.github.com')));
      const secret = fits && core.plugins.secret(connection, 'token');
      if (secret) return secret;
    }
    return undefined;
  };
  const registry: Logins = (host) => {
    for (const { id, fields, filled, state } of core.plugins.connections()) {
      if (state === 'off' || !fields.registry || !filled.includes('password')) continue;
      const named = hostOf(fields.registry);
      if (named !== host && !(host === HUB && named && hubHosts.has(named))) continue;
      const password = core.plugins.secret(id, 'password');
      if (password && fields.user)
        return { user: fields.user, password, plain: fields.registry.trim().startsWith('http://') };
    }
    const own = host === HUB ? undefined : token(host);
    return own ? { user: product(host), password: own } : undefined;
  };
  return { registry, token };
};
const product = (host: string) => (/gitlab/.test(host) ? 'oauth2' : 'token');
