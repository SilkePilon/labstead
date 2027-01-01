import type { Account, Me } from '@labstead/protocol';
import { type Item, type Permission, permissions, permissionsOf, type Rule } from '@labstead/sdk';
import type { Access, Core } from '../core.ts';
import { Problem } from '../problem.ts';
import { canOf, choices, exceptionsOf, firstLevel, levels, type Marks, OWNER, stricter } from './levels.ts';
import { type AccountStore, createAccountStore, type Stored } from './store.ts';

export interface AccountChange {
  name?: string;
  mail?: string | null;
  level?: string;
  marks?: Marks;
  apps?: string[] | null;
  paused?: boolean;
}
export interface Facts {
  via: string;
  invited?: { until: number };
}
export interface OwnAccess extends Access {
  store: AccountStore;
  me(id: string): Me | null;
  owner(): Stored | undefined;
  add(
    account: Pick<Stored, 'id' | 'kind' | 'name'> & AccountChange & { logo?: string | null; ready?: boolean },
  ): Account;
  change(id: string, change: AccountChange): Account;
  remove(id: string): void;
  show(account: Stored): Account;
  describe(read: (account: Stored) => Facts): void;
}

const names: Record<Permission, string> = {
  status: 'view status',
  logs: 'read logs',
  pages: 'edit pages',
  devices: 'control devices',
  requests: 'approve requests',
  alerts: 'mute alerts',
  jobs: 'run jobs',
  propose: 'propose changes',
  restart: 'restart apps',
  updates: 'install updates',
  install: 'install apps',
  change: 'change apps',
  machines: 'restart machines',
  delete: 'delete data',
  shell: 'open a terminal',
  secrets: 'read secrets',
  plugins: 'add plugins',
  access: 'manage access',
};
const local: ReadonlySet<Permission> = new Set(['status', 'logs', 'pages', 'alerts', 'plugins', 'access']);
const wide: ReadonlySet<Permission> = new Set(['machines', 'plugins', 'access']);
const automation = Object.fromEntries(
  permissions.map((permission) => [
    permission,
    permission === 'access' || permission === 'secrets' ? 'block' : 'allow',
  ]),
) as Record<Permission, Rule>;

export const createAccess = (core: Core): OwnAccess => {
  const store = createAccountStore(core.db);
  let facts: (account: Stored) => Facts = (account) => ({ via: account.kind === 'assistant' ? 'Assistant' : '' });

  const levelOf = (account: Stored) => (account.id === 'chat' ? core.settings.get().assistant.mode : account.level);
  const marksNow = (account: Stored) => (levelOf(account) === account.level ? account.marks : {});
  const marksOf = (account: Stored) => exceptionsOf(account.kind, levelOf(account), marksNow(account));
  const shut = (permission: Permission) => core.config.readOnly && !local.has(permission);
  const limited = (can: Record<Permission, Rule>) =>
    Object.fromEntries(
      permissions.map((permission) => [permission, shut(permission) ? 'block' : can[permission]]),
    ) as Record<Permission, Rule>;
  const meOf = (account: Stored): Me => ({
    id: account.id,
    name: account.name,
    kind: account.kind,
    level: levelOf(account),
    can: limited(canOf(account.kind, levelOf(account), marksNow(account))),
    apps: account.level === OWNER ? null : account.apps,
  });
  const active = (account: Stored | undefined) =>
    Boolean(account?.ready && !account.paused && (account.kind !== 'assistant' || core.settings.get().assistant.on));

  const own = (me: Me, permission: Permission, app?: string): Rule => {
    if (shut(permission)) return 'block';
    let now = me;
    if (me.kind !== 'automation') {
      const account = store.get(me.id);
      if (!account || !active(account)) return 'block';
      now = meOf(account);
    }
    if (me.reads && permission !== 'status' && permission !== 'logs') return 'block';
    if (now.apps && (app ? !now.apps.includes(app) : wide.has(permission))) return 'block';
    return now.can[permission];
  };
  const rule: Access['rule'] = (me, permission, app) => {
    const first = own(me, permission, app);
    if (!me.person || first === 'block') return first;
    const person = access.me(me.person.id);
    return person ? stricter(first, own(person, permission, app)) : 'block';
  };
  const scoped = (me: Me) => {
    const apps = store.get(me.id)?.apps ?? me.apps;
    const more = me.person ? (store.get(me.person.id)?.apps ?? null) : null;
    return apps && more ? apps.filter((app) => more.includes(app)) : (apps ?? more);
  };
  const clean = (account: Stored, change: AccountChange): Stored => {
    const next = { ...account, ...(change.name === undefined ? {} : { name: change.name }) };
    if (change.mail !== undefined) {
      next.mail = change.mail?.toLowerCase() || null;
      if (next.mail && store.list().some((one) => one.id !== account.id && one.mail === next.mail))
        throw new Problem(409, 'mail', 'Another account has this mail address', { fields: { mail: 'Already used' } });
    }
    if (account.level === OWNER) {
      if (change.level !== undefined || change.marks || change.apps || change.paused)
        throw new Problem(409, 'owner', 'The owner always has full access');
      return next;
    }
    if (change.level !== undefined) {
      if (!Object.hasOwn(levels[account.kind], change.level))
        throw new Problem(422, 'level', `"${change.level}" is not a level for this account`);
      next.level = change.level;
      next.marks = {};
    }
    if (change.marks) {
      const wrong = Object.entries(change.marks).find(([, mark]) => mark && !choices[account.kind].includes(mark));
      if (wrong)
        throw new Problem(422, 'rule', `"${names[wrong[0] as Permission]}" can only be allowed or blocked here`);
      next.marks = exceptionsOf(account.kind, next.level, change.marks);
    }
    if (change.apps !== undefined) next.apps = change.apps && [...new Set(change.apps)];
    if (change.paused !== undefined) next.paused = change.paused;
    return next;
  };

  const access: OwnAccess = {
    store,
    rule,
    me(id) {
      const account = store.get(id);
      return account && active(account) ? meOf(account) : null;
    },
    owner: () => store.list().find((account) => account.level === OWNER),
    seesKind(me, id) {
      const kind = core.items.kind(id);
      const whole = { ...me, reads: false };
      const may = (permission: Permission) => rule(whole, permission) === 'allow';
      return may('status') && permissionsOf(kind ?? {}).some(may);
    },
    sees(me, item: Item) {
      if (!access.seesKind(me, item.kind)) return false;
      const apps = scoped(me);
      if (!apps) return true;
      const app = item.kind === 'app' ? item.id : item.app;
      return app !== undefined && apps.includes(app);
    },
    check(me, permission, app) {
      const answer = rule(me, permission, app);
      if (answer === 'allow') return;
      if (answer === 'ask') throw new Problem(403, 'approval', `${me.name} needs approval to ${names[permission]}`);
      if (core.config.readOnly && me.level === OWNER) throw new Problem(403, 'readonly', 'Read-only mode is on');
      throw new Problem(403, 'blocked', `${me.name} is not allowed to ${names[permission]}`);
    },
    accounts: () =>
      store
        .list()
        .filter((account) => account.ready || account.kind !== 'user' || account.level !== OWNER)
        .filter((account) => account.kind !== 'assistant' || core.settings.get().assistant.on)
        .map((account) => access.show(account)),
    system(name) {
      const account = store.get(name);
      if (account?.kind === 'assistant') return meOf(account);
      return {
        id: name,
        name: name.charAt(0).toUpperCase() + name.slice(1),
        kind: 'automation',
        level: 'automation',
        can: automation,
        apps: null,
      };
    },
    through(helper, person) {
      const me = access.system(helper);
      const can = Object.fromEntries(
        permissions.map((permission) => [permission, stricter(me.can[permission], person.can[permission])]),
      ) as Me['can'];
      const both = { ...me, can, person: { id: person.id, name: person.name } };
      return { ...both, apps: scoped(both) };
    },
    add({ id, kind, name, logo, ready, mail, ...change }) {
      const first: Stored = {
        id,
        kind,
        name,
        mail: null,
        logo: logo ?? null,
        level: firstLevel[kind],
        marks: {},
        apps: null,
        paused: false,
        ready: ready ?? true,
        added: Date.now(),
        seen: null,
      };
      if (mail) Object.assign(first, clean(first, { mail }));
      if (change.level === OWNER) return access.show(store.put({ ...first, level: OWNER }));
      return access.show(store.put(clean(first, change)));
    },
    change(id, change) {
      const account = store.get(id);
      if (!account) throw new Problem(404, 'account', 'This account does not exist anymore');
      const next = store.put(clean({ ...account, level: levelOf(account), marks: marksNow(account) }, change));
      if (id === 'chat' && change.level) core.settings.save({ assistant: { mode: change.level as 'ask' } });
      core.bus.emit('access', { account: id, gone: next.paused });
      return access.show(next);
    },
    remove(id) {
      const account = store.get(id);
      if (!account) return;
      if (account.level === OWNER) throw new Problem(409, 'owner', 'The owner can not be removed');
      if (account.kind === 'assistant')
        throw new Problem(409, 'assistant', 'Turn off the assistant in the settings instead');
      store.remove(id);
      core.bus.emit('access', { account: id, gone: true });
    },
    show: (account) => ({
      id: account.id,
      kind: account.kind,
      name: account.name,
      ...(account.mail ? { mail: account.mail } : {}),
      ...(account.logo ? { logo: account.logo } : {}),
      ...facts(account),
      level: levelOf(account),
      marks: marksOf(account),
      apps: account.apps,
      paused: account.paused,
      added: account.added,
      seen: account.seen,
    }),
    describe(read) {
      facts = read;
    },
  };
  return access;
};
