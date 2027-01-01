import { randomBytes } from 'node:crypto';
import type {
  Account,
  CallInput,
  LogEntry,
  Me,
  ReadToken,
  Settings,
  SignInMethod,
  SignInProvider,
  Ticket,
} from '@labstead/protocol';
import { canOf, exceptionsOf, type Marks } from '../../server/src/access/levels.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
export const PASSWORD = 'labstead-demo';
export const tickets = { invite: 'KIMS-2345-GAST-6789', back: 'SAMS-2345-BACK-6789' };

export class Refused extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;
  constructor(status: number, message: string, code = 'refused', fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}
export interface Caller {
  id: string;
  host: string;
}
interface Stage {
  owner: string;
  now: number;
  settings: Settings;
  apps: string[];
  tellMe: () => void;
  saveMode: (mode: Settings['assistant']['mode']) => void;
}

const word = (groups: number) =>
  Array.from({ length: groups }, () => randomBytes(3).toString('hex').slice(0, 4).toUpperCase()).join('-');

export function createAccess({ owner, now, settings, apps, tellMe, saveMode }: Stage) {
  const some = apps.slice(0, 2);
  const account = (own: Partial<Account> & Pick<Account, 'id' | 'kind' | 'name' | 'level'>): Account => ({
    via: '',
    marks: {},
    apps: null,
    paused: false,
    added: now - 48 * DAY,
    seen: now,
    ...own,
  });
  const accounts = new Map<string, Account>(
    [
      account({ id: 'alex', kind: 'user', name: owner, via: 'Passkey', level: 'owner', mail: 'alex@example.com' }),
      account({
        id: 'sam',
        kind: 'user',
        name: 'Sam',
        via: 'Passkey',
        level: 'member',
        marks: { jobs: 'block' },
        seen: now - 74 * MINUTE,
      }),
      account({
        id: 'kim',
        kind: 'user',
        name: 'Kim',
        via: 'Password',
        level: 'guest',
        marks: { requests: 'allow' },
        apps: some,
        added: now - 30 * DAY,
        seen: now - 2 * DAY,
      }),
      account({ id: 'chat', kind: 'assistant', name: 'Chat', via: 'Assistant', level: 'ask', seen: now - 2 * MINUTE }),
      account({
        id: 'tasks',
        kind: 'assistant',
        name: 'Background tasks',
        via: 'Assistant',
        level: 'ask',
        marks: { restart: 'allow', alerts: 'allow' },
        seen: now - 38 * MINUTE,
      }),
      account({
        id: 'laptop',
        kind: 'agent',
        name: 'Claude Code on laptop',
        via: 'MCP',
        logo: 'claude-ai',
        level: 'propose',
        marks: { jobs: 'allow' },
        seen: now - 190 * MINUTE,
      }),
      account({
        id: 'codex',
        kind: 'agent',
        name: 'Codex on desktop',
        via: 'MCP',
        level: 'read',
        added: now - 40 * DAY,
        seen: now - 23 * DAY,
      }),
    ].map((one) => [one.id, one]),
  );
  const method = (type: 'passkey' | 'password', name: string, days: number): SignInMethod => ({
    id: type === 'password' ? 'password' : `key-${name}`,
    type,
    name,
    added: now - days * DAY,
    used: now - HOUR,
    here: true,
  });
  const methods = new Map<string, SignInMethod[]>([
    [
      'alex',
      [
        method('passkey', 'iCloud Keychain', 48),
        { ...method('passkey', 'Bitwarden', 20), host: 'lab.example.com', here: false },
        method('password', 'Password', 48),
      ],
    ],
    ['sam', [method('passkey', 'Google Password Manager', 46), method('password', 'Password', 46)]],
    ['kim', [method('password', 'Password', 30)]],
  ]);
  const passwords = new Map(['alex', 'sam', 'kim'].map((id) => [id, PASSWORD]));
  const tokens = new Map<string, ReadToken[]>([
    ['alex', [{ id: 'prometheus', name: 'Prometheus', added: now - 12 * DAY, used: now - MINUTE }]],
  ]);
  const codes = new Map<string, { account: string; reason: Ticket['reason']; until: number }>();
  const addresses = new Map<string, number | null>([
    ['labstead.home.example', null],
    ['lab.example.com', now - 20 * DAY],
  ]);
  let provider: SignInProvider | null = null;
  let expected: (Pick<Account, 'level' | 'marks' | 'apps'> & { until: number }) | null = null;

  const invite = (code: string, one: Account, reason: Ticket['reason'], lasts: number) => {
    codes.set(code, { account: one.id, reason, until: now + lasts });
    return code;
  };
  const noor = account({
    id: 'noor',
    kind: 'user',
    name: 'Noor',
    level: 'guest',
    apps: some,
    added: now,
    seen: null,
    invited: { until: now + DAY },
  });
  accounts.set(noor.id, noor);
  invite(tickets.invite, noor, 'invite', DAY);
  invite(tickets.back, accounts.get('sam')!, 'return', HOUR);

  const log: LogEntry[] = [];
  const note = (
    who: string,
    what: string,
    more: Partial<Pick<LogEntry, 'on' | 'result' | 'note'>> = {},
    time = Date.now(),
  ) => {
    const one = accounts.get(who);
    log.push({
      id: String(log.length + 1),
      time,
      who: { id: who, name: one?.name ?? 'Updates', kind: one?.kind ?? 'automation' },
      what,
      result: 'done',
      ...more,
    });
  };
  const past: [hours: number, who: string, what: string, more?: Parameters<typeof note>[2]][] = [
    [0.1, 'alex', 'Signed in', { note: 'From 192.0.2.14' }],
    [0.6, 'tasks', 'Restart', { on: { kind: 'app', id: apps[0]!, name: apps[0]! } }],
    [0.7, 'chat', 'Change memory limit', { result: 'waiting', on: { kind: 'app', id: 'immich', name: 'Immich' } }],
    [1.3, 'sam', 'Signed in', { note: 'From 192.0.2.20' }],
    [1.4, 'sam', 'Run now', { result: 'blocked', on: { kind: 'job', id: 'media-scan', name: 'Media scan' } }],
    [3.2, 'laptop', 'Propose changes', { on: { kind: 'app', id: 'forgejo', name: 'Forgejo' } }],
    [
      5.5,
      'updates',
      'Update',
      {
        on: { kind: 'app', id: 'jellyfin', name: 'Jellyfin' },
        note: '10.11.0 to 10.11.1',
      },
    ],
    [26, 'sam', 'Tried to sign in', { result: 'failed', note: 'From 192.0.2.20' }],
    [27, 'alex', 'Allowed the address lab.example.com'],
    [30, 'alex', 'Changed the access of Kim'],
    [49, 'kim', 'Signed in', { note: 'From 192.0.2.31' }],
    [52, 'chat', 'Restart', { result: 'declined', on: { kind: 'machine', id: 'mini', name: 'Mini' } }],
  ];
  for (let round = 6; round >= 0; round--)
    for (const [hours, who, what, more] of [...past].reverse())
      note(who, what, more, now - (hours + round * 72) * HOUR);

  const find = (id: string) => {
    const one = accounts.get(id);
    if (!one) throw new Refused(404, 'This account does not exist anymore');
    return one;
  };
  const meOf = (id: string): Me => {
    const { name, kind, level, marks, apps } = find(id);
    return { id, name, kind, level, can: canOf(kind, level, marks), apps };
  };
  const own = (id: string) => methods.get(id) ?? [];
  const show = (one: Account): Account => ({
    ...one,
    level: one.id === 'chat' ? settings.assistant.mode : one.level,
    via:
      one.kind !== 'user' || one.invited
        ? one.via
        : own(one.id).some(({ type }) => type === 'passkey')
          ? 'Passkey'
          : 'Password',
  });
  const change = (
    id: string,
    next: Partial<Pick<Account, 'name' | 'mail' | 'level' | 'marks' | 'apps' | 'paused'>>,
  ) => {
    const before = find(id);
    if (before.level === 'owner' && (next.level || next.marks || next.apps || next.paused))
      throw new Refused(409, 'The owner always has full access', 'owner');
    const level = next.level ?? show(before).level;
    const marks: Marks = next.marks ?? (next.level ? {} : before.marks);
    const after = { ...before, ...next, level, marks: exceptionsOf(before.kind, level, marks) };
    accounts.set(id, after);
    if (id === 'chat' && next.level) saveMode(next.level as 'ask');
    tellMe();
    return show(after);
  };
  const enter = (id: string) => {
    const one = find(id);
    if (one.paused) throw new Refused(403, 'Access is paused', 'paused');
    accounts.set(id, { ...one, seen: Date.now() });
    note(id, 'Signed in', { note: 'From 127.0.0.1' });
    return id;
  };
  const ticket = (code: string) => {
    const clean = code.toUpperCase().replace(/[^0-9A-Z]/g, '');
    const entry = [...codes].find(([known]) => known.replaceAll('-', '') === clean);
    if (!entry || entry[1].until < Date.now()) throw new Refused(410, 'This link has expired. Ask for a new one');
    return { code: entry[0], ...entry[1] };
  };
  const use = (code: string) => {
    const { code: known, account: id } = ticket(code);
    codes.delete(known);
    const { invited: _, ...one } = find(id);
    accounts.set(id, one);
    return id;
  };
  const linkOf = (code: string, { host }: Caller) => `http://${host}/#enter/${code}`;
  const clientOf = (query: string) => {
    const name = new URLSearchParams(query).get('client_id');
    if (!name) throw new Refused(404, 'This request is not known anymore. Start the sign-in again from the agent');
    return name;
  };
  const taken = (name: string, except?: string) => {
    if ([...accounts.values()].some((one) => one.id !== except && one.name.toLowerCase() === name.toLowerCase()))
      throw new Refused(409, `The name ${name} is already used`, 'name', { name: 'This name is already used' });
  };

  const calls = {
    'access.list': () =>
      [...accounts.values()].filter(({ kind }) => kind !== 'assistant' || settings.assistant.on).map(show),
    'access.save'({ id, ...next }: CallInput<'access.save'>, who: Caller) {
      const before = find(id);
      if (next.paused && id === who.id) throw new Refused(409, 'The own account can not be paused');
      if (next.name) taken(next.name, id);
      const after = change(id, next);
      note(who.id, `Changed the access of ${before.name}`);
      return after;
    },
    'access.invite'(input: CallInput<'access.invite'>, who: Caller) {
      taken(input.name);
      const until = Date.now() + DAY;
      const one = account({
        ...input,
        mail: input.mail || undefined,
        marks: input.marks ?? {},
        apps: input.apps ?? null,
        id: `user-${randomBytes(4).toString('hex')}`,
        kind: 'user',
        added: Date.now(),
        seen: null,
      });
      const link = linkOf(invite(word(4), one, 'invite', DAY), who);
      accounts.set(one.id, { ...one, invited: { until } });
      note(who.id, `Invited ${input.name}`);
      return { account: { ...one, invited: { until, link } }, link };
    },
    'access.agent'({ name, level, marks, apps }: CallInput<'access.agent'>, who: Caller) {
      const one = account({
        id: `agent-${randomBytes(4).toString('hex')}`,
        kind: 'agent',
        name,
        via: 'MCP',
        level,
        marks: marks ?? {},
        apps: apps ?? null,
        added: Date.now(),
        seen: null,
      });
      accounts.set(one.id, one);
      note(who.id, `Added the agent ${name}`);
      setTimeout(() => accounts.has(one.id) && accounts.set(one.id, { ...one, seen: Date.now() }), 4000);
      return { account: one, token: `plt_${randomBytes(24).toString('base64url')}`, address: `http://${who.host}/mcp` };
    },
    'access.remove'({ id }: { id: string }, who: Caller) {
      const { name } = find(id);
      accounts.delete(id);
      note(who.id, `Removed ${name}`);
      tellMe();
    },
    'access.methods': (_: unknown, who: Caller) => own(who.id),
    'access.forget'({ method: id }: { method: string }, who: Caller) {
      if (own(who.id).length < 2) throw new Refused(409, 'The last way to sign in can not be removed');
      methods.set(
        who.id,
        own(who.id).filter((one) => one.id !== id),
      );
    },
    'access.password'({ current, next }: CallInput<'access.password'>, who: Caller) {
      const before = passwords.get(who.id);
      if (own(who.id).some(({ type }) => type === 'password') && before !== current)
        throw new Refused(403, 'The current password is not correct', 'password', { current: 'Not correct' });
      passwords.set(who.id, next);
      methods.set(who.id, [
        ...own(who.id).filter(({ type }) => type !== 'password'),
        { ...method('password', 'Password', 0), added: Date.now() },
      ]);
    },
    'access.code'({ id }: { id: string }, who: Caller) {
      const one = find(id);
      if (one.level === 'owner')
        throw new Refused(403, 'The owner gets back in with the reset-login command on the server');
      const lasts = one.invited ? DAY : HOUR;
      const code = invite(word(4), one, one.invited ? 'invite' : 'return', lasts);
      if (one.invited) accounts.set(id, { ...one, invited: { until: Date.now() + lasts } });
      note(who.id, `Made a login code for ${one.name}`);
      return { code, until: Date.now() + lasts, link: linkOf(code, who) };
    },
    'access.expect'({ level, marks, apps }: CallInput<'access.expect'>, who: Caller) {
      const until = Date.now() + 10 * MINUTE;
      expected = { level, marks: marks ?? {}, apps: apps ?? null, until };
      return { address: `http://${who.host}/mcp`, until };
    },
    'access.request': ({ query }: { query: string }) => {
      const name = clientOf(query);
      const { until: _, ...choice } = expected ?? { level: 'read', marks: {}, apps: null, until: 0 };
      return { client: name, name, address: '127.0.0.1:33418', known: null, ...choice };
    },
    'access.answer'({ query, yes, ...input }: CallInput<'access.answer'>, who: Caller) {
      const name = input.name ?? clientOf(query);
      const link = `http://${who.host}/health`;
      if (!yes) return { link, account: null };
      const one = account({
        id: `agent-${randomBytes(4).toString('hex')}`,
        kind: 'agent',
        name,
        via: 'MCP',
        level: input.level ?? expected?.level ?? 'read',
        marks: input.marks ?? expected?.marks ?? {},
        apps: input.apps ?? expected?.apps ?? null,
        added: Date.now(),
        seen: null,
      });
      expected = null;
      accounts.set(one.id, one);
      note(who.id, `Connected the agent ${name}`);
      setTimeout(() => accounts.has(one.id) && accounts.set(one.id, { ...one, seen: Date.now() }), 1500);
      return { link, account: one };
    },
    'access.provider': () => provider,
    'access.setProvider'(input: CallInput<'access.setProvider'>, who: Caller) {
      if (input && !/example/.test(input.issuer))
        throw new Refused(422, `No sign-in provider was found at ${input.issuer}`, 'issuer', {
          issuer: 'Not reachable',
        });
      if (input) {
        const { secret, ...rest } = input;
        provider = {
          ...rest,
          filled: Boolean(secret) || Boolean(provider?.filled),
          redirect: `http://${who.host}/api/auth/callback/oidc`,
        };
      } else provider = null;
      return provider;
    },
    'access.addresses': () => [...addresses].map(([host, added]) => ({ host, added })),
    'access.address'({ host, allowed }: CallInput<'access.address'>) {
      if (/[/\s]/.test(host))
        throw new Refused(422, 'Enter only the name, like home.example.com', 'host', { host: 'Not an address' });
      if (allowed) addresses.set(host, Date.now());
      else addresses.delete(host);
    },
    'access.tokens': (_: unknown, who: Caller) => tokens.get(who.id) ?? [],
    'access.addToken'({ name }: { name: string }, who: Caller) {
      const entry = { id: randomBytes(4).toString('hex'), name, added: Date.now(), used: null };
      tokens.set(who.id, [...(tokens.get(who.id) ?? []), entry]);
      return { token: `plr_${randomBytes(24).toString('base64url')}`, entry };
    },
    'access.removeToken': ({ id }: { id: string }, who: Caller) =>
      void tokens.set(
        who.id,
        (tokens.get(who.id) ?? []).filter((one) => one.id !== id),
      ),
    'access.log': ({ before = Number.MAX_SAFE_INTEGER, who, limit = 50 }: CallInput<'access.log'>) =>
      log
        .filter((entry) => entry.time < before && (!who || entry.who.id === who))
        .sort((a, b) => b.time - a.time)
        .slice(0, limit),
  };

  const passkeys = (host: string) => !/^(\d|\[)/.test(host);
  return {
    calls,
    meOf,
    passkeys,
    saw: (id: string) => void accounts.set(id, { ...find(id), seen: Date.now() }),
    exists: (id: string) => accounts.has(id) && !accounts.get(id)!.paused,
    provider: () => (provider?.on ? provider.name : null),
    enterPassword(name: string, password: string) {
      const one = [...accounts.values()].find(
        (one) => one.kind === 'user' && one.name.toLowerCase() === name.toLowerCase(),
      );
      if (!one || passwords.get(one.id) !== password) throw new Refused(401, 'The name or password is not correct');
      return enter(one.id);
    },
    readTicket(code: string, host: string): Ticket {
      const { account: id, reason, until } = ticket(code);
      return { name: find(id).name, reason, until, ways: passkeys(host) ? ['passkey', 'password'] : ['password'] };
    },
    enterTicket(code: string, password: string) {
      const id = use(code);
      passwords.set(id, password);
      methods.set(id, [{ ...method('password', 'Password', 0), added: Date.now() }]);
      return enter(id);
    },
    passkeyOptions: (host: string, adding: string | null) => ({
      challenge: randomBytes(32).toString('base64url'),
      timeout: MINUTE,
      ...(adding
        ? {
            rp: { id: host.split(':')[0], name: settings.name },
            user: { id: Buffer.from(adding).toString('base64url'), name: adding, displayName: adding },
            pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
            authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
          }
        : { rpId: host.split(':')[0], userVerification: 'preferred', allowCredentials: [] }),
    }),
    claim(id: string, name: string) {
      const code = 'KLAM-2345-HOME-6789';
      const account = find(id);
      accounts.set(id, { ...account, name });
      invite(code, account, 'claim', HOUR / 2);
      return { ticket: code, until: Date.now() + HOUR / 2 };
    },
    ticketOwner: (code: string) => ticket(code).account,
    addPasskey(id: string, credential: string, code?: string) {
      const known = code ? use(code) : id;
      const key = { ...method('passkey', 'This browser', 0), added: Date.now(), used: null, id: credential };
      methods.set(known, [...own(known), key]);
      return code ? enter(known) : known;
    },
    enterPasskey(credential: string) {
      const id = [...methods].find(([, list]) => list.some((one) => one.id === credential))?.[0];
      if (!id) throw new Refused(401, 'This passkey is not known here');
      return enter(id);
    },
  };
}
export type DevAccess = ReturnType<typeof createAccess>;
