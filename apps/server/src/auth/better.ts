import { passkey } from '@better-auth/passkey';
import { APIError } from 'better-auth/api';
import { betterAuth } from 'better-auth/minimal';
import type { BetterAuthOptions, BetterAuthPlugin } from 'better-auth/types';
import type { Foundation } from '../foundation.ts';
import type { Visit } from '../http/visit.ts';
import { messageOf } from '../problem.ts';
import { product } from '../product.ts';
import { authAdapter } from './adapter.ts';
import { options as models } from './models.ts';
import type { People } from './people.ts';
import { PROVIDER, type SignInWith } from './provider.ts';
import type { Tickets } from './tickets.ts';

const KEPT = 4;
const DAY = 86_400;
export const ipHeader = 'x-visit-ip';
export interface Finished {
  finish(ticket: string, way: 'passkey' | 'password', host: string): { account: string; reason: string } | null;
}

const build = async (
  core: Foundation,
  people: People,
  tickets: Tickets,
  finished: Finished,
  provider: SignInWith | null,
  { origin, host, base, url }: Visit,
) => {
  const log = core.log('login');
  const https = origin.startsWith('https:');
  const plugins: BetterAuthPlugin[] = [
    passkey({
      rpID: new URL(origin).hostname,
      rpName: core.settings.get().name,
      origin,
      schema: models.passkey,
      authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
      registration: {
        requireSession: false,
        resolveUser({ context }) {
          const ticket = context ? tickets.find(context) : null;
          const account = ticket && core.access.store.get(ticket.account);
          if (!account) throw new APIError('UNAUTHORIZED', { message: 'This link has expired. Ask for a new one' });
          return { id: account.id, name: account.name };
        },
        afterVerification({ verification, user, context }) {
          const credential = verification.registrationInfo!.credential.id;
          if (!context) {
            people.used(user.id, credential, host, true);
            return;
          }
          const done = finished.finish(context, 'passkey', host);
          if (!done) throw new APIError('UNAUTHORIZED', { message: 'This link has expired. Ask for a new one' });
          people.used(done.account, credential, host, true);
          return { userId: done.account };
        },
      },
      authentication: {
        afterVerification({ clientData }) {
          const user = core.db.get<{ userId: string }>(
            'SELECT userId FROM auth_passkeys WHERE credentialID = ?',
            clientData.id,
          );
          if (user) people.used(user.userId, clientData.id, host);
        },
      },
    }),
  ];
  const resource = `${url}/mcp`;
  const oauth = !provider && !base && (https || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(origin));
  if (provider) plugins.push((await provider.plugin()) as unknown as BetterAuthPlugin);
  if (oauth) {
    const [{ mcp }, { jwt }] = await Promise.all([import('@better-auth/mcp'), import('better-auth/plugins/jwt')]);
    plugins.push(
      jwt({ schema: models.jwt, disableSettingJwtHeader: true }),
      mcp({
        resource,
        loginPage: '/agent',
        consentPage: '/agent',
        scopes: ['lab', 'offline_access'],
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: 'infer',
        grantTypes: ['authorization_code', 'refresh_token'],
        refreshTokenExpiresIn: 90 * DAY,
        schema: models.oauth,
      }) as unknown as BetterAuthPlugin,
    );
  }
  const auth = betterAuth({
    ...models.models,
    appName: product.name,
    baseURL: `${url}/api/auth`,
    basePath: `${base}/api/auth`,
    secret: core.secrets.derive('login'),
    database: authAdapter(core.db),
    trustedOrigins: [origin],
    telemetry: { enabled: false },
    rateLimit: { enabled: false },
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 },
    account: {
      ...models.models.account,
      accountLinking: {
        enabled: true,
        trustedProviders: [PROVIDER],
        allowDifferentEmails: true,
        updateUserInfoOnLink: false,
      },
    },
    session: { ...models.models.session, expiresIn: 30 * DAY, updateAge: DAY },
    advanced: {
      cookiePrefix: product.id,
      useSecureCookies: https,
      defaultCookieAttributes: { path: base || '/' },
      ipAddress: { ipAddressHeaders: [ipHeader] },
      database: { validateSchema: false },
    },
    logger: {
      level: 'warn',
      log: (level, message, ...more) =>
        log[level === 'error' ? 'warn' : 'debug'](
          message,
          more.length ? { details: more.map(messageOf).join(' ') } : {},
        ),
    },
    databaseHooks: {
      session: {
        create: {
          async before(session) {
            if (!core.access.me(session.userId))
              throw new APIError('FORBIDDEN', { code: 'paused', message: 'Access is paused' });
          },
          async after(session) {
            const me = core.access.me(session.userId);
            if (me)
              core.audit.add({
                who: me,
                what: 'Signed in',
                result: 'done',
                ...(session.ipAddress ? { note: `From ${session.ipAddress}` } : {}),
              });
          },
        },
      },
    },
    plugins,
  } satisfies BetterAuthOptions);
  await auth.$context;
  return { auth, resource, oauth };
};
export type Instance = Awaited<ReturnType<typeof build>>;

export const createInstances = (
  core: Foundation,
  people: People,
  tickets: Tickets,
  finished: Finished,
  provider: SignInWith,
) => {
  const instances = new Map<string, Promise<Instance>>();
  const take = (key: string, make: () => Promise<Instance>) => {
    const known = instances.get(key);
    instances.delete(key);
    const instance = known ?? make();
    instances.set(key, instance);
    instance.catch(() => instances.delete(key));
    if (instances.size > KEPT) instances.delete(instances.keys().next().value!);
    return instance;
  };
  return {
    at: (visit: Visit) => take(visit.url, () => build(core, people, tickets, finished, null, visit)),
    withProvider: (visit: Visit) =>
      take(`${visit.url} provider`, () => build(core, people, tickets, finished, provider, visit)),
    forget: () => instances.clear(),
  };
};
