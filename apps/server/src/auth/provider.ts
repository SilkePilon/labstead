import { randomBytes } from 'node:crypto';
import type { SignInFailure, SignInProvider } from '@labstead/protocol';
import { APIError } from 'better-auth/api';
import type { Foundation } from '../foundation.ts';
import { messageOf, Problem } from '../problem.ts';
import type { People } from './people.ts';

export const PROVIDER = 'oidc';
interface Saved {
  name: string;
  issuer: string;
  client: string;
  secret: string | null;
  on: boolean;
  level: string | null;
  passwords: boolean;
  basic: boolean;
}
export type ProviderInput = Omit<Saved, 'secret' | 'basic'> & { secret?: string };
interface Profile {
  sub?: unknown;
  email?: unknown;
  email_verified?: unknown;
  name?: unknown;
  preferred_username?: unknown;
}
const discovery = (issuer: string) => `${issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`;
const refuse = (code: SignInFailure, message: string) => new APIError('FORBIDDEN', { code, message });

export const createProvider = (core: Foundation, people: People) => {
  const { settings, secrets, access, db } = core;
  const load = () => JSON.parse(settings.state('provider') ?? 'null') as Saved | null;
  let now = load();

  const check = async (issuer: string) => {
    let found: {
      issuer?: string;
      authorization_endpoint?: string;
      token_endpoint?: string;
      jwks_uri?: string;
      token_endpoint_auth_methods_supported?: string[];
    };
    try {
      const answer = await fetch(discovery(issuer), { signal: AbortSignal.timeout(10_000) });
      if (!answer.ok) throw new Error(`it answered ${answer.status}`);
      found = (await answer.json()) as typeof found;
    } catch (error) {
      const cause = error instanceof Error && error.cause ? error.cause : error;
      throw new Problem(422, 'issuer', `No sign-in provider was found at ${discovery(issuer)}: ${messageOf(cause)}`, {
        fields: { issuer: 'Not reachable' },
      });
    }
    if (!found.authorization_endpoint || !found.token_endpoint || !found.jwks_uri)
      throw new Problem(422, 'issuer', 'This address does not describe an OpenID Connect provider', {
        fields: { issuer: 'Not a provider' },
      });
    if (found.issuer?.replace(/\/+$/, '') !== issuer.replace(/\/+$/, ''))
      throw new Problem(422, 'issuer', `The provider calls itself ${found.issuer}. Use that as the issuer`, {
        fields: { issuer: 'Different issuer' },
      });
    return { basic: found.token_endpoint_auth_methods_supported?.includes('client_secret_basic') ?? true };
  };
  const freeName = (wanted: string) => {
    const taken = new Set(
      access.store
        .list()
        .filter((one) => one.kind === 'user')
        .map((one) => one.name.toLowerCase()),
    );
    const base = wanted.trim().slice(0, 34) || 'New user';
    for (let count = 1; ; count++) {
      const name = count === 1 ? base : `${base} ${count}`;
      if (!taken.has(name.toLowerCase())) return name;
    }
  };
  const accountFor = (profile: Profile): string => {
    const subject = String(profile.sub ?? '');
    if (!subject) throw refuse('failed', 'The provider did not say who this is');
    const known = db.get<{ userId: string }>(
      'SELECT userId FROM auth_logins WHERE providerId = ? AND accountId = ?',
      PROVIDER,
      subject,
    );
    if (known) return known.userId;
    const verified = profile.email_verified === true || profile.email_verified === 'true';
    const mail = verified && typeof profile.email === 'string' ? profile.email.toLowerCase() : null;
    const invited = mail ? access.store.list().find((one) => one.kind === 'user' && one.mail === mail) : undefined;
    if (invited) {
      if (!invited.ready) {
        access.store.put({ ...invited, ready: true });
        core.audit.add({ who: invited, what: 'Accepted the invite', result: 'done', note: `With ${now!.name}` });
      }
      return invited.id;
    }
    if (!now?.level)
      throw verified
        ? refuse('no_account', 'There is no account with this mail address. Ask for an invite')
        : refuse('not_verified', 'The provider did not verify the mail address');
    const id = `user-${randomBytes(6).toString('hex')}`;
    const name = freeName(String(profile.name ?? profile.preferred_username ?? profile.email ?? ''));
    access.add({ id, kind: 'user', name, level: now.level, mail });
    people.add(id, name);
    core.audit.add({ who: access.me(id)!, what: 'Made an account', result: 'done', note: `With ${now.name}` });
    return id;
  };

  return {
    name: () => (now?.on ? now.name : null),
    passwords: () => !now?.on || now.passwords,
    show: (redirect: string): SignInProvider | null => {
      if (!now) return null;
      const { secret, basic, ...rest } = now;
      return { ...rest, filled: secret !== null, redirect };
    },
    async save(input: ProviderInput | null) {
      if (input) {
        const { basic } = await check(input.issuer);
        const same = now?.issuer === input.issuer && now.client === input.client;
        const secret = input.secret ? secrets.seal(input.secret) : same ? now!.secret : null;
        now = { ...input, secret, basic };
        if (!input.passwords && !input.on) now.passwords = true;
      } else {
        now = null;
        db.run('DELETE FROM auth_logins WHERE providerId = ?', PROVIDER);
      }
      settings.remember('provider', now && JSON.stringify(now));
    },
    async plugin() {
      if (!now?.on) throw new Problem(404, 'provider', 'No sign-in provider is set up');
      const { genericOAuth } = await import('better-auth/plugins/generic-oauth');
      return genericOAuth({
        config: [
          {
            providerId: PROVIDER,
            name: now.name,
            discoveryUrl: discovery(now.issuer),
            clientId: now.client,
            ...(now.secret ? { clientSecret: secrets.open(now.secret) } : {}),
            authentication: now.basic ? 'basic' : 'post',
            scopes: ['openid', 'profile', 'email'],
            pkce: true,
            requireIdTokenVerification: true,
            mapProfileToUser(profile) {
              const id = accountFor(profile as Profile);
              return { email: people.email(id), emailVerified: true, name: access.store.get(id)!.name };
            },
          },
        ],
      });
    },
  };
};
export type SignInWith = ReturnType<typeof createProvider>;
