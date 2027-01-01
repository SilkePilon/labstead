import { type Boot, failures, type Way } from '@labstead/protocol';
import { isAPIError } from 'better-auth/api';
import type { Module, Who } from '../core.ts';
import type { Foundation } from '../foundation.ts';
import { pathIn, type Visit } from '../http/visit.ts';
import { Problem } from '../problem.ts';
import { product } from '../product.ts';
import { type Addresses, createAddresses } from './addresses.ts';
import { type Agents, createAgents } from './agents.ts';
import { createInstances, type Instance, ipHeader } from './better.ts';
import { addLoginCalls } from './calls.ts';
import { type Claim, createClaim } from './claim.ts';
import { hashToken } from './codes.ts';
import { createPeople, type People } from './people.ts';
import { createProvider, PROVIDER, type SignInWith } from './provider.ts';
import { createReaders, type Readers } from './readers.ts';
import { authTables } from './tables.ts';
import { createTickets, type Tickets } from './tickets.ts';

export const SITE = 'main';
const DAY = 86_400_000;
const open: Record<string, 'GET' | 'POST'> = {
  'passkey/generate-register-options': 'GET',
  'passkey/generate-authenticate-options': 'GET',
  'passkey/verify-registration': 'POST',
  'passkey/verify-authentication': 'POST',
  'oauth2/authorize': 'GET',
  'oauth2/token': 'POST',
  'oauth2/register': 'POST',
  'oauth2/revoke': 'POST',
  'callback/oidc': 'GET',
  jwks: 'GET',
};
export const fromAgents = new Set(['oauth2/token', 'oauth2/register', 'oauth2/revoke']);

export interface Auth {
  people: People;
  tickets: Tickets;
  agents: Agents;
  claim: Claim;
  addresses: Addresses;
  readers: Readers;
  provider: SignInWith;
  withProvider(visit: Visit): Promise<Instance>;
  forget(): void;
  who(request: Request, visit: Visit, reply: Headers): Promise<Who | null>;
  still(who: Who): boolean;
  at(visit: Visit): Promise<Instance>;
  headers(request: Request, visit: Visit): Headers;
  handle(request: Request, visit: Visit): Promise<Response>;
  forward(path: string, request: Request, visit: Visit, body: unknown): Promise<Response>;
  refuse(request: Request, visit: Visit): Promise<Response>;
  finish(ticket: string, way: Way, host: string): { account: string; reason: string } | null;
  state(visit: Visit, who: Who | null): { state: Boot['state']; code: boolean; ways: Way[]; provider: string | null };
  module: Module;
}

export const addAuthTables = (db: Foundation['db']) =>
  db.migrate([
    { id: 'auth-1', sql: authTables },
    {
      id: 'auth-2',
      sql: `
        CREATE TABLE auth_tickets (hash TEXT PRIMARY KEY, account TEXT NOT NULL, reason TEXT NOT NULL, until INTEGER NOT NULL) WITHOUT ROWID;
        CREATE INDEX auth_tickets_account ON auth_tickets (account);
        CREATE TABLE auth_keys (credential TEXT PRIMARY KEY, user TEXT NOT NULL, host TEXT NOT NULL, used INTEGER) WITHOUT ROWID;
        CREATE INDEX auth_keys_host ON auth_keys (host);
        CREATE TABLE auth_tokens (hash TEXT PRIMARY KEY, account TEXT NOT NULL, added INTEGER NOT NULL) WITHOUT ROWID;
        CREATE INDEX auth_tokens_account ON auth_tokens (account);
        CREATE TABLE auth_readers (id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, user TEXT NOT NULL, name TEXT NOT NULL, added INTEGER NOT NULL, used INTEGER) WITHOUT ROWID;
        CREATE TABLE auth_agents (client TEXT NOT NULL, user TEXT NOT NULL, account TEXT NOT NULL, PRIMARY KEY (client, user)) WITHOUT ROWID;
      `,
    },
  ]);

const withoutCookie = (headers: Headers, part: string) => {
  const kept = (headers.get('cookie') ?? '').split(/;\s*/).filter((one) => one && !one.split('=')[0]!.endsWith(part));
  if (kept.length) headers.set('cookie', kept.join('; '));
  else headers.delete('cookie');
};
const bearer = (request: Request) => /^bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];

export const createAuth = (core: Foundation): Auth => {
  const log = core.log('login');
  const { db, access } = core;
  addAuthTables(db);
  if (db.note('key') !== core.secrets.id) {
    if (db.note('key')) {
      log.warn(
        'The secret key is not the one this data folder was made with. Keys of connections have to be entered again, and everyone has to sign in again',
      );
      db.run('DELETE FROM auth_jwks');
      db.run('DELETE FROM auth_sessions');
    }
    db.write('key', core.secrets.id);
  }
  const people = createPeople(db);
  const tickets = createTickets(db);
  const agents = createAgents(core);
  const claim = createClaim();
  const addresses = createAddresses(core);
  const readers = createReaders(db);
  const provider = createProvider(core, people);
  let daily: NodeJS.Timeout | null = null;

  const finish: Auth['finish'] = (ticket, way, host) => {
    const taken = tickets.take(ticket);
    const account = taken && access.store.get(taken.account);
    if (!account || !taken) return null;
    access.store.put({ ...account, ready: true, paused: account.level === 'owner' ? false : account.paused });
    if (account.level === 'owner') addresses.allow(host);
    const what = { claim: 'Claimed this site', invite: 'Accepted the invite', return: 'Used a login code' }[
      taken.reason
    ];
    core.audit.add({
      who: access.me(account.id) ?? account,
      what,
      result: 'done',
      note: way === 'passkey' ? 'With a passkey' : 'With a password',
    });
    return { account: account.id, reason: taken.reason };
  };
  const instances = createInstances(core, people, tickets, { finish }, provider);

  const headersFor = (request: Request, visit: Visit) => {
    const headers = new Headers(request.headers);
    headers.delete(ipHeader);
    headers.delete('x-forwarded-host');
    headers.delete('x-forwarded-proto');
    headers.set('host', visit.host);
    if (visit.ip) headers.set(ipHeader, visit.ip);
    return headers;
  };
  const send = async (
    path: string,
    request: Request,
    visit: Visit,
    change: (headers: Headers) => string | undefined,
  ) => {
    const headers = headersFor(request, visit);
    const body = change(headers);
    headers.delete('content-length');
    const { auth } = await (path.startsWith('/api/auth/callback/')
      ? instances.withProvider(visit)
      : instances.at(visit));
    return auth.handler(
      new Request(visit.url + path, { method: request.method, headers, ...(body === undefined ? {} : { body }) }),
    );
  };
  const agentOf = async (request: Request, visit: Visit, token: string): Promise<Who | null> => {
    const reader = readers.find(token);
    const person = reader && access.me(reader.user);
    if (person) return { me: { ...person, reads: true }, site: SITE, session: `reader:${reader.id}` };
    const own = agents.token(token);
    const byToken = own && access.me(own);
    if (byToken) return { me: byToken, site: SITE, session: `token:${hashToken(token)}` };
    if (agents.isToken(token) || token.split('.').length !== 3) return null;
    const { auth, resource, oauth } = await instances.at(visit);
    if (!oauth) return null;
    const { requireMcpAuth } = await import('@better-auth/mcp');
    let found: Who | null = null;
    await requireMcpAuth(
      auth as never,
      (_, claims) => {
        const id = agents.accountOf(String(claims.azp), String(claims.sub));
        const me = id && access.me(id);
        if (me && access.me(String(claims.sub)))
          found = { me, site: SITE, session: `client:${claims.azp}:${claims.sub}` };
        return new Response(null);
      },
      { resource },
    )(
      new Request(`${visit.url}/mcp`, {
        method: request.method,
        headers: headersFor(request, visit),
      }),
    );
    return found;
  };

  const auth: Auth = {
    people,
    tickets,
    agents,
    claim,
    finish,
    addresses,
    readers,
    provider,
    withProvider: instances.withProvider,
    forget: instances.forget,
    at: instances.at,
    headers: headersFor,
    async who(request, visit, reply) {
      if (core.config.demo) {
        const owner = access.owner();
        const me = owner && access.me(owner.id);
        return me ? { me, site: SITE, session: 'demo' } : null;
      }
      const token = bearer(request);
      let who: Who | null = null;
      if (token) who = await agentOf(request, visit, token);
      else if (request.headers.get('cookie')?.includes(`${product.id}.session_token=`)) {
        const instance = await instances.at(visit);
        const { headers, response } = await instance.auth.api.getSession({
          headers: headersFor(request, visit),
          returnHeaders: true,
        });
        for (const cookie of headers?.getSetCookie() ?? []) reply.append('set-cookie', cookie);
        const me = response && access.me(response.user.id);
        if (me) who = { me, site: SITE, session: response.session.id };
      }
      if (who) access.store.saw(who.me.id);
      return who;
    },
    still(who) {
      if (!access.me(who.me.id)) return false;
      const { session = '' } = who;
      if (session === 'demo') return core.config.demo !== null;
      const [kind, client = '', user = ''] = session.split(':');
      if (kind === 'reader') return readers.has(client, who.me.id);
      if (kind === 'token') return db.get('SELECT 1 FROM auth_tokens WHERE hash = ?', client) !== undefined;
      if (kind === 'client') return agents.accountOf(client, user) === who.me.id;
      return people.signedIn(who.me.id, session);
    },
    async handle(request, visit) {
      const { search } = new URL(request.url);
      const pathname = pathIn(request, visit);
      const path = pathname.replace(/^\/api\/auth\//, '');
      const known =
        pathname.startsWith('/.well-known/') || (Object.hasOwn(open, path) && open[path] === request.method);
      if (!known) throw new Problem(404, 'path', 'This address does not exist');
      const body = request.method === 'POST' ? await request.text() : undefined;
      if (path === 'passkey/generate-register-options') return registerOptions(request, visit, pathname + search);
      const response = await send(pathname + search, request, visit, (headers) => {
        if (path === 'passkey/verify-registration' && /"createSession"\s*:\s*true/.test(body ?? ''))
          withoutCookie(headers, '.session_token');
        return body;
      });
      if (path === `callback/${PROVIDER}` && response.status >= 400) {
        const { code } = (await response.json().catch(() => ({}))) as { code?: string };
        const failure = failures.find((known) => known === code) ?? 'failed';
        return new Response(null, { status: 302, headers: { location: `${visit.base}/?error=${failure}` } });
      }
      return response;
    },
    forward(path, request, visit, body) {
      return send(path, request, visit, (headers) => {
        headers.set('content-type', 'application/json');
        return JSON.stringify(body);
      });
    },
    async refuse(request, visit) {
      const { auth: better, resource, oauth } = await instances.at(visit);
      if (oauth) {
        const { requireMcpAuth } = await import('@better-auth/mcp');
        const headers = headersFor(request, visit);
        return requireMcpAuth(better as never, () => new Response(null, { status: 401 }), { resource })(
          new Request(`${visit.url}/mcp`, { headers }),
        );
      }
      return Response.json(
        {
          jsonrpc: '2.0',
          error: {
            code: -32_000,
            message: 'Use the token of an agent. Signing in with the browser needs an https address',
          },
          id: null,
        },
        { status: 401, headers: { 'www-authenticate': `Bearer realm="${product.id}"` } },
      );
    },
    state(visit, who) {
      const ready = access.owner()?.ready;
      const signedIn = addresses.knows(visit)
        ? core.settings.ready() || who?.me.level !== 'owner'
          ? 'ready'
          : 'setup'
        : 'address';
      const ways = people.ways(visit.host, visit.passkeys).filter((way) => way !== 'password' || provider.passwords());
      return {
        state: !ready ? 'claim' : !who ? 'login' : signedIn,
        code: claim.needsCode(visit),
        ways,
        provider: provider.name(),
      };
    },
    module: {
      name: 'login',
      start() {
        const tidy = () => {
          db.run('DELETE FROM auth_sessions WHERE expiresAt < ?', new Date().toISOString());
          db.run('DELETE FROM auth_checks WHERE expiresAt < ?', new Date().toISOString());
          tickets.tidy();
          agents.tidy();
        };
        tidy();
        daily = setInterval(tidy, DAY);
        if (core.config.demo || access.owner()?.ready) return;
        log.info(`This site has no owner yet. Open it and create the first account. Setup code: ${claim.code}`);
      },
      stop() {
        if (daily) clearInterval(daily);
      },
    },
  };
  const registerOptions = async (request: Request, visit: Visit, path: string) => {
    const ticket = new URL(request.url).searchParams.get('context');
    const response = await send(path, request, visit, (headers) => {
      if (ticket) withoutCookie(headers, '.session_token');
      return undefined;
    });
    if (!response.ok) return response;
    const answer = (await response.json()) as { user: { name: string } };
    const account = ticket ? tickets.find(ticket)?.account : (await auth.who(request, visit, new Headers()))?.me.id;
    const name = (account && access.store.get(account)?.name) || answer.user.name;
    return Response.json(
      { ...answer, user: { ...answer.user, name, displayName: name } },
      { headers: response.headers },
    );
  };
  core.bus.on('access', ({ account, gone }) => {
    if (gone) people.signOut(account);
  });
  access.describe((account) => {
    const invited = account.ready ? null : tickets.invited(account.id);
    return {
      via: account.kind === 'assistant' ? 'Assistant' : account.kind === 'agent' ? 'MCP' : people.via(account.id),
      ...(account.ready ? {} : { invited: { until: invited?.until ?? account.added } }),
    };
  });
  addLoginCalls(core, auth);
  return auth;
};
export const problemOf = (error: unknown) => {
  if (!isAPIError(error)) return error;
  const status = error.statusCode;
  return new Problem(
    status === 401 || status === 403 || status === 404 || status === 429 ? status : 400,
    'login',
    error.body?.message ?? error.message,
  );
};
