import { randomBytes } from 'node:crypto';
import { enterPath, type Me } from '@labstead/protocol';
import type { Foundation } from '../foundation.ts';
import type { CallContext } from '../http/api.ts';
import { createLimits } from '../http/limits.ts';
import type { Visit } from '../http/visit.ts';
import { Problem } from '../problem.ts';
import { unitsFor } from '../settings/defaults.ts';
import { type Auth, problemOf } from './index.ts';
import { PROVIDER } from './provider.ts';

const MINUTE = 60_000;
const expired = () => new Problem(410, 'ticket', 'This link has expired. Ask for a new one');

export const addLoginCalls = (core: Foundation, auth: Auth) => {
  const { access, audit } = core;
  const { people, tickets, agents, claim } = auth;
  const limits = createLimits();
  const note = (who: Me, what: string, result: 'done' | 'failed' = 'done', more?: string) =>
    audit.add({ who, what, result, ...(more ? { note: more } : {}) });
  const from = (context: CallContext) => context.visit.ip ?? 'unknown';
  const linkOf = (code: string, context: CallContext) => (core.config.url ?? context.visit.url) + enterPath(code);

  const callback = (visit: Visit) => `${core.config.url ?? visit.url}/api/auth/callback/${PROVIDER}`;
  const enter = async (id: string | null, password: string, { request, visit, reply }: CallContext) => {
    const { auth: better } = await auth.at(visit);
    const email = people.email(id ?? 'nobody');
    try {
      const { headers } = await better.api.signInEmail({
        body: { email, password, rememberMe: true },
        headers: auth.headers(request, visit),
        returnHeaders: true,
      });
      for (const cookie of headers.getSetCookie()) reply.append('set-cookie', cookie);
      if (id) people.used(id, `password:${id}`, '');
    } catch (error) {
      throw problemOf(error);
    }
  };
  const hash = async (password: string, context: CallContext) =>
    (await (await auth.at(context.visit)).auth.$context).password.hash(password);
  const target = (id: string) => {
    const account = access.store.get(id);
    if (!account) throw new Problem(404, 'account', 'This account does not exist anymore');
    return account;
  };
  const freeName = (name: string, except?: string) => {
    const taken = access.store
      .list()
      .some(
        (one) => one.kind === 'user' && one.ready && one.id !== except && one.name.toLowerCase() === name.toLowerCase(),
      );
    if (taken)
      throw new Problem(409, 'name', `The name ${name} is already used`, {
        fields: { name: 'This name is already used' },
      });
  };

  core.api.open({
    'login.claim': ({ name, code, timeZone, language }, context) => {
      if (access.owner()?.ready) throw new Problem(409, 'claimed', 'This site already has an owner');
      limits.take('claim', 20, 10 * MINUTE);
      claim.check(context.visit, code);
      const id = access.owner()?.id ?? `user-${randomBytes(6).toString('hex')}`;
      const now = access.owner();
      if (now) access.store.put({ ...now, name });
      else access.add({ id, kind: 'user', name, level: 'owner', ready: false });
      people.add(id, name);
      core.settings.save({ units: unitsFor({ timeZone, language }) });
      const { code: ticket, until } = tickets.make(id, 'claim');
      return { ticket, until };
    },
    'login.ticket': ({ ticket }, context) => {
      limits.take(`ticket:${from(context)}`, 20, 10 * MINUTE);
      const found = tickets.find(ticket);
      const account = found && access.store.get(found.account);
      if (!account) throw expired();
      return {
        name: account.name,
        reason: found.reason,
        until: found.until,
        ways: [...(context.visit.passkeys ? (['passkey'] as const) : []), 'password'],
      };
    },
    'login.password': async ({ ticket, password }, context) => {
      limits.take(`ticket:${from(context)}`, 20, 10 * MINUTE);
      if (!tickets.find(ticket)) throw expired();
      const hashed = await hash(password, context);
      const done = auth.finish(ticket, 'password', context.visit.host);
      if (!done) throw expired();
      people.setPassword(done.account, hashed);
      if (done.reason === 'return') {
        people.signOut(done.account);
        core.live.drop(done.account);
      }
      await enter(done.account, password, context);
    },
    'login.provider': async (_, context) => {
      limits.take(`provider:${from(context)}`, 30, 10 * MINUTE);
      const { visit, request, reply } = context;
      const { auth: better } = await auth.withProvider(visit);
      try {
        const { headers, response } = await better.api.signInSocial({
          body: {
            provider: PROVIDER,
            callbackURL: `${visit.base}/`,
            errorCallbackURL: `${visit.base}/`,
            disableRedirect: true,
          },
          headers: auth.headers(request, visit),
          returnHeaders: true,
        });
        for (const cookie of headers.getSetCookie()) reply.append('set-cookie', cookie);
        return { link: response.url! };
      } catch (error) {
        throw problemOf(error);
      }
    },
    'login.enter': async ({ name, password }, context) => {
      const key = name.toLowerCase();
      limits.take('enter', 120, MINUTE);
      limits.take(`enter:${from(context)}:${key}`, 8, 5 * MINUTE);
      limits.take(`enter:${key}`, 40, 15 * MINUTE);
      const account = access.store
        .list()
        .find((one) => one.kind === 'user' && one.ready && one.name.toLowerCase() === key);
      if (!auth.provider.passwords() && account?.level !== 'owner')
        throw new Problem(403, 'passwords', `Sign in with ${auth.provider.name()}`);
      try {
        await enter(account?.id ?? null, password, context);
      } catch (error) {
        if (account)
          note(
            access.me(account.id) ?? { ...account, can: {} as Me['can'] },
            'Tried to sign in',
            'failed',
            `From ${from(context)}`,
          );
        if (error instanceof Problem && error.status === 401)
          throw new Problem(401, 'login', 'The name or password is not correct');
        throw error;
      }
      limits.clear(`enter:${from(context)}:${key}`);
      limits.clear(`enter:${key}`);
    },
  });

  core.api.own({
    'login.leave': async ({ everywhere }, { who, request, visit, reply }) => {
      const { auth: better } = await auth.at(visit);
      const { headers } = await better.api.signOut({ headers: auth.headers(request, visit), returnHeaders: true });
      for (const cookie of headers.getSetCookie()) reply.append('set-cookie', cookie);
      if (everywhere) {
        people.signOut(who.me.id);
        core.live.drop(who.me.id);
        note(who.me, 'Signed out everywhere');
      }
    },
    'access.password': async ({ current, next }, context) => {
      const { who } = context;
      if (who.me.kind !== 'user') throw new Problem(403, 'blocked', 'Only people have a password');
      limits.take(`password:${who.me.id}`, 10, 10 * MINUTE);
      const stored = people.password(who.me.id);
      const better = (await auth.at(context.visit)).auth;
      if (
        stored &&
        !(await (await better.$context).password.verify({ hash: stored.password, password: current ?? '' }))
      )
        throw new Problem(403, 'password', 'The current password is not correct', {
          fields: { current: 'Not correct' },
        });
      people.setPassword(who.me.id, await hash(next, context));
      people.signOut(who.me.id, who.session);
      core.live.drop(who.me.id, who.session);
      note(who.me, stored ? 'Changed the password' : 'Added a password');
    },
    'access.methods': (_, { who, visit }) => people.methods(who.me.id, visit.host),
    'access.forget': ({ method }, { who, visit }) => {
      const methods = people.methods(who.me.id, visit.host);
      const gone = methods.find((one) => one.id === method);
      if (!gone) throw new Problem(404, 'method', 'This way to sign in does not exist anymore');
      if (methods.length === 1) throw new Problem(409, 'method', 'The last way to sign in can not be removed');
      people.forget(who.me.id, method);
      note(who.me, `Removed the ${gone.type} ${gone.type === 'passkey' ? gone.name : ''}`.trim());
    },
    'access.list': () => access.accounts(),
    'access.save': ({ id, ...change }, { who }) => {
      const before = target(id);
      if (change.paused && id === who.me.id) throw new Problem(409, 'self', 'The own account can not be paused');
      if (change.mail !== undefined && before.level === 'owner' && id !== who.me.id)
        throw new Problem(403, 'owner', 'Only the owner can change this mail address');
      if (change.name !== undefined && before.kind === 'user') freeName(change.name, id);
      const account = access.change(id, change);
      if (change.name !== undefined && before.kind === 'user') people.add(id, change.name);
      const what =
        change.paused !== undefined
          ? change.paused
            ? 'Paused'
            : 'Resumed'
          : change.name !== undefined && Object.keys(change).length === 1
            ? 'Renamed'
            : 'Changed the access of';
      note(who.me, `${what} ${what === 'Renamed' ? `${before.name} to ${account.name}` : account.name}`);
      return account;
    },
    'access.invite': (input, context) => {
      if (input.level === 'owner') throw new Problem(422, 'level', 'There is only one owner');
      freeName(input.name);
      const id = `user-${randomBytes(6).toString('hex')}`;
      access.add({ ...input, id, kind: 'user', ready: false });
      people.add(id, input.name);
      const { code } = tickets.make(id, 'invite');
      const link = linkOf(code, context);
      note(context.who.me, `Invited ${input.name}`);
      const account = access.show(target(id));
      return { account: { ...account, invited: { ...account.invited!, link } }, link };
    },
    'access.code': ({ id }, context) => {
      const account = target(id);
      if (account.kind !== 'user') throw new Problem(409, 'account', 'Only people can use a login code');
      if (account.level === 'owner')
        throw new Problem(403, 'owner', 'The owner gets back in with the reset-login command on the server');
      const { code, until } = tickets.make(id, account.ready ? 'return' : 'invite');
      note(context.who.me, `Made a login code for ${account.name}`);
      return { code, until, link: linkOf(code, context) };
    },
    'access.agent': ({ name, client, level, marks, apps }, { who, visit }) => {
      const { account, token } = agents.create({ name, client, level, marks: marks ?? {}, apps: apps ?? null });
      note(who.me, `Added the agent ${name}`);
      return { account, token, address: `${visit.url}/mcp` };
    },
    'access.expect': ({ client, level, marks, apps }, { who, visit }) => ({
      address: `${visit.url}/mcp`,
      until: agents.expect(who.me.id, { client, level, marks: marks ?? {}, apps: apps ?? null }),
    }),
    'access.request': ({ query }, { who }) => agents.request(query, who.me.id),
    'access.answer': async ({ query, yes, ...input }, { who, request, visit }) => {
      const asked = agents.request(query, who.me.id);
      const answer = await auth.forward('/api/auth/oauth2/consent', request, visit, {
        accept: yes,
        oauth_query: query.replace(/^\?/, ''),
      });
      const body = (await answer.json().catch(() => ({}))) as {
        url?: string;
        message?: string;
        error_description?: string;
      };
      if (!answer.ok || !body.url)
        throw new Problem(
          400,
          'agent',
          body.error_description ?? body.message ?? 'The agent could not be connected. Start the sign-in again',
        );
      const account = yes
        ? agents.approve(query, who.me.id, { marks: asked.marks, apps: asked.apps, level: asked.level, ...input })
        : null;
      note(who.me, yes ? `Connected the agent ${account!.name}` : `Declined the agent ${asked.name}`);
      return { link: body.url, account };
    },
    'access.remove': ({ id }, { who }) => {
      const account = target(id);
      if (id === who.me.id) throw new Problem(409, 'self', 'The own account can not be removed');
      access.remove(id);
      if (account.kind === 'agent') agents.remove(id);
      else {
        tickets.drop(id);
        auth.readers.drop(id);
        people.remove(id);
      }
      note(who.me, `Removed ${account.name}`);
    },
    'access.provider': (_, { visit }) => auth.provider.show(callback(visit)),
    'access.setProvider': async (input, { who, visit }) => {
      await auth.provider.save(input);
      auth.forget();
      note(who.me, input ? `Set up signing in with ${input.name}` : 'Removed the sign-in provider');
      return auth.provider.show(callback(visit));
    },
    'access.addresses': () => auth.addresses.list(),
    'access.address': ({ host, allowed }, { who, visit }) => {
      if (!URL.canParse(`http://${host}`) || new URL(`http://${host}`).pathname !== '/')
        throw new Problem(422, 'host', 'Enter only the name, like home.example.com', {
          fields: { host: 'Not an address' },
        });
      if (!allowed && host === visit.host) throw new Problem(409, 'host', 'This address is in use right now');
      if (allowed) auth.addresses.allow(host);
      else auth.addresses.forget(host);
      note(who.me, `${allowed ? 'Allowed' : 'Removed'} the address ${host}`);
    },
    'access.tokens': (_, { who }) => auth.readers.list(who.me.id),
    'access.addToken': ({ name }, { who }) => {
      if (who.me.kind !== 'user') throw new Problem(403, 'blocked', 'Only people can make an access token');
      note(who.me, `Made the access token ${name}`);
      return auth.readers.add(who.me.id, name);
    },
    'access.removeToken': ({ id }, { who }) => {
      if (!auth.readers.remove(who.me.id, id))
        throw new Problem(404, 'token', 'This access token does not exist anymore');
      note(who.me, 'Removed an access token');
    },
    'access.log': (input) => audit.read(input),
  });
};
