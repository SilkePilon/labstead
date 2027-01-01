import { type Permission, permissions } from '@labstead/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { canOf, levels } from '../src/access/levels.ts';
import { itemOf } from './kit/parts.ts';
import { startTest, type TestServer, type Visitor } from './kit/server.ts';

const table: Record<string, Record<string, { allow: Permission[]; ask?: Permission[] }>> = {
  user: {
    guest: { allow: ['status'] },
    member: { allow: ['status', 'pages', 'devices', 'requests', 'alerts', 'jobs', 'restart'] },
    admin: { allow: [...permissions] },
  },
  assistant: {
    read: { allow: ['status', 'logs'] },
    ask: {
      allow: ['status', 'logs', 'pages', 'propose'],
      ask: ['devices', 'requests', 'alerts', 'jobs', 'restart', 'updates', 'install', 'change', 'machines', 'plugins'],
    },
    full: {
      allow: [
        'status',
        'logs',
        'pages',
        'devices',
        'requests',
        'alerts',
        'jobs',
        'propose',
        'restart',
        'updates',
        'install',
        'change',
        'machines',
        'plugins',
      ],
      ask: ['delete', 'shell', 'secrets'],
    },
  },
  agent: {
    read: { allow: ['status', 'logs'] },
    propose: { allow: ['status', 'logs', 'pages', 'propose'] },
    full: {
      allow: [
        'status',
        'logs',
        'pages',
        'devices',
        'requests',
        'alerts',
        'jobs',
        'propose',
        'restart',
        'updates',
        'install',
        'change',
        'machines',
      ],
    },
  },
};

describe('levels', () => {
  for (const [kind, rows] of Object.entries(table)) {
    it(`has the levels of ${kind}`, () => expect(Object.keys(levels[kind as 'user'])).toEqual(Object.keys(rows)));
    for (const [level, { allow, ask = [] }] of Object.entries(rows)) {
      it(`${kind} ${level}`, () => {
        const can = canOf(kind as 'user', level, {});
        for (const permission of permissions)
          expect([permission, can[permission]]).toEqual([
            permission,
            allow.includes(permission) ? 'allow' : ask.includes(permission) ? 'ask' : 'block',
          ]);
      });
    }
  }
  it('keeps access away from the assistant and agents, and from approval for people', () => {
    expect(canOf('assistant', 'full', { access: 'allow' }).access).toBe('block');
    expect(canOf('agent', 'full', { access: 'allow', shell: 'ask' })).toMatchObject({
      access: 'block',
      shell: 'block',
    });
    expect(canOf('user', 'owner', { status: 'block' }).status).toBe('allow');
    expect(canOf('user', '__proto__', {}).status).toBe('block');
  });
});

describe('accounts', () => {
  let server: TestServer;
  let owner: Visitor;
  beforeAll(async () => {
    server = await startTest();
    owner = await server.owner();
    await owner.call('settings.save', { assistant: { on: true } });
  });
  afterAll(() => server.clean());
  const byName = async (name: string) => (await owner.call('access.list', {})).find((one) => one.name === name)!;

  it('has the two accounts of the assistant, only when it is on', async () => {
    expect(await byName('Chat')).toMatchObject({ kind: 'assistant', level: 'ask', via: 'Assistant' });
    expect(await byName('Background tasks')).toMatchObject({ kind: 'assistant', level: 'ask' });
    await owner.call('settings.save', { assistant: { on: false } });
    expect(await byName('Chat')).toBeUndefined();
    expect(server.core.access.rule(server.core.access.system('chat'), 'status')).toBe('block');
    await owner.call('settings.save', { assistant: { on: true } });
  });
  it('joins the level of the chat and the mode in the settings', async () => {
    await owner.call('access.save', { id: 'chat', marks: { restart: 'allow' } });
    expect(await byName('Chat')).toMatchObject({ marks: { restart: 'allow' } });
    await owner.call('access.save', { id: 'chat', level: 'full' });
    expect(server.core.settings.get().assistant.mode).toBe('full');
    expect(await byName('Chat')).toMatchObject({ level: 'full', marks: {} });
    await owner.call('settings.save', { assistant: { mode: 'read' } });
    expect(await byName('Chat')).toMatchObject({ level: 'read' });
  });
  it('never takes anything from the owner', async () => {
    const me = await byName('Alex');
    for (const change of [
      { level: 'guest' },
      { paused: true },
      { apps: ['jellyfin'] },
      { marks: { access: 'block' as const } },
    ])
      await expect(owner.call('access.save', { id: me.id, ...change })).rejects.toThrow();
    await expect(owner.call('access.remove', { id: me.id })).rejects.toThrow();
    const admin = await server.join(owner, 'Robin', 'admin');
    await expect(admin.call('access.save', { id: me.id, mail: 'robin@example.com' })).rejects.toThrow('Only the owner');
    await expect(admin.call('access.invite', { name: 'Second', level: 'owner' })).rejects.toThrow('only one owner');
    await expect(admin.call('access.code', { id: me.id })).rejects.toThrow('owner');
    expect(await owner.boot()).toMatchObject({ me: { level: 'owner', apps: null } });
  });
  it('drops marks that equal the level and resets them with a new level', async () => {
    const guest = await server.join(owner, 'Kim', 'guest');
    expect(await owner.call('access.save', { id: guest.id, marks: { status: 'allow', jobs: 'allow' } })).toMatchObject({
      marks: { jobs: 'allow' },
    });
    expect((await guest.boot()).me.can).toMatchObject({ jobs: 'allow', pages: 'block' });
    expect(await owner.call('access.save', { id: guest.id, level: 'member' })).toMatchObject({ marks: {} });
    await expect(owner.call('access.save', { id: guest.id, marks: { jobs: 'ask' } })).rejects.toThrow(
      'allowed or blocked',
    );
  });
  it('limits an account to its apps', async () => {
    const guest = await server.join(owner, 'Noor', 'admin', ['jellyfin']);
    const { access } = server.core;
    const me = access.me(guest.id)!;
    expect(access.rule(me, 'restart', 'jellyfin')).toBe('allow');
    expect(access.rule(me, 'restart', 'vault')).toBe('block');
    expect(access.rule(me, 'machines')).toBe('block');
    expect(access.sees(me, itemOf('app', 'jellyfin'))).toBe(true);
    expect(access.sees(me, itemOf('container', 'c1', { app: 'jellyfin' }))).toBe(true);
    expect(access.sees(me, itemOf('app', 'vault'))).toBe(false);
    expect(access.sees(me, itemOf('machine', 'mini'))).toBe(false);
    await expect(guest.call('access.list', {})).rejects.toMatchObject({ status: 403 });
  });
  it('shows a kind only to those with the permission it names', async () => {
    const { access } = server.core;
    const guest = await server.join(owner, 'Lou', 'guest');
    const member = await server.join(owner, 'Max', 'member');
    expect(access.sees(access.me(guest.id)!, itemOf('stream', 's1'))).toBe(false);
    expect(access.sees(access.me(guest.id)!, itemOf('machine', 'mini'))).toBe(true);
    expect(access.sees(access.me(member.id)!, itemOf('stream', 's1'))).toBe(true);
    expect(access.sees(access.me(member.id)!, itemOf('logError', 'e1'))).toBe(false);
    expect(access.sees(access.me(server.core.access.owner()!.id)!, itemOf('logError', 'e1'))).toBe(true);
    expect([access.seesKind(access.me(guest.id)!, 'stream'), access.seesKind(access.me(guest.id)!, 'app')]).toEqual([
      false,
      true,
    ]);
    await owner.call('access.save', { id: guest.id, marks: { logs: 'allow' } });
    expect(access.sees(access.me(guest.id)!, itemOf('logError', 'e1'))).toBe(true);
    const { token } = await member.call('access.addToken', { name: 'Script' });
    server.items.put(itemOf('stream', 's1'), itemOf('logError', 'e1'));
    const script = server.visitor({ authorization: `Bearer ${token}` });
    const read = async (topic: string) => (await (await script.fetch(`/api/read/${topic}`)).json()) as unknown[];
    expect([(await read('items:stream')).length, (await read('items:logError')).length]).toEqual([1, 0]);
  });
  it('lets the assistant do no more than the person who asks', async () => {
    const { access } = server.core;
    await owner.call('access.save', { id: 'chat', level: 'full' });
    const member = await byName('Max');
    const both = access.through('chat', access.me(member.id)!);
    expect(both.person).toMatchObject({ name: 'Max' });
    expect(access.rule(both, 'restart', 'jellyfin')).toBe('allow');
    expect(access.rule(both, 'delete', 'jellyfin')).toBe('block');
    await owner.call('access.save', { id: member.id, paused: true });
    expect(access.rule(both, 'restart', 'jellyfin')).toBe('block');
  });
  it('gives automations all but access and secrets', () => {
    const { access } = server.core;
    const me = access.system('updates');
    expect(me).toMatchObject({ name: 'Updates', kind: 'automation' });
    expect([access.rule(me, 'updates'), access.rule(me, 'access'), access.rule(me, 'secrets')]).toEqual([
      'allow',
      'block',
      'block',
    ]);
  });
  it('signs agents in with a token until they are removed', async () => {
    const { account, token } = await owner.call('access.agent', {
      name: 'Claude Code',
      client: 'claude',
      level: 'propose',
    });
    expect(account).toMatchObject({ kind: 'agent', via: 'MCP', logo: 'claude' });
    const agent = server.visitor({ authorization: `Bearer ${token}` });
    expect(await agent.boot()).toMatchObject({ me: { id: account.id, kind: 'agent' } });
    await expect(agent.call('access.list', {})).rejects.toThrow('not allowed to manage access');
    await owner.call('access.remove', { id: account.id });
    expect(await agent.boot()).toMatchObject({ state: 'login' });
    expect(JSON.stringify(server.core.db.all('SELECT * FROM auth_tokens'))).not.toContain(token);
  });
  it('lets people read with an access token and nothing more', async () => {
    const { token, entry } = await owner.call('access.addToken', { name: 'Script' });
    const script = server.visitor({ authorization: `Bearer ${token}` });
    expect(await script.call('plugins.catalog', {}).catch((error) => error.status)).toBe(404);
    for (const name of ['settings.save', 'access.list', 'access.password', 'access.tokens', 'login.leave'] as const)
      await expect(script.call(name, {} as never)).rejects.toThrow('can only read');
    server.items.put(itemOf('app', 'jellyfin'));
    expect(await (await script.fetch('/api/read/items:app')).json()).toMatchObject([{ id: 'jellyfin' }]);
    await owner.call('access.removeToken', { id: entry.id });
    expect((await script.fetch('/api/read/items:app')).status).toBe(401);
  });
  it('writes a log with search by person and pages', async () => {
    const all = await owner.call('access.log', { limit: 200 });
    expect(all.some((entry) => entry.what === 'Invited Robin' && entry.who.name === 'Alex')).toBe(true);
    expect(all.some((entry) => entry.result === 'blocked' && entry.who.name === 'Claude Code')).toBe(true);
    const mine = await owner.call('access.log', { who: all.at(-1)!.who.id, limit: 5 });
    const more = await owner.call('access.log', { who: all.at(-1)!.who.id, limit: 5, before: mine.at(-1)!.time });
    expect(mine).toHaveLength(5);
    expect(new Set([...mine, ...more].map((entry) => entry.id)).size).toBe(mine.length + more.length);
  });
  it('removes entries after a year', () => {
    const { audit } = server.core;
    const before = audit.read({ limit: 1000 }).length;
    expect(audit.tidy(Date.now() + 364 * 86_400_000)).toBe(0);
    expect(audit.tidy(Date.now() + 366 * 86_400_000)).toBe(before);
  });
});

describe('read-only mode', () => {
  let server: TestServer;
  let owner: Visitor;
  beforeAll(async () => {
    server = await startTest({ LABSTEAD_READ_ONLY: 'on' });
    owner = await server.owner();
  });
  afterAll(() => server.clean());

  it('leaves the owner only what stays inside the site', () => {
    const { can } = server.core.access.accounts().length
      ? server.core.access.me(server.core.access.accounts()[0]!.id)!
      : ({} as never);
    const open = permissions.filter((permission) => can[permission] === 'allow');
    expect(open).toEqual(['status', 'logs', 'pages', 'alerts', 'plugins', 'access']);
  });
  it('blocks the accounts of the server too', () => {
    const by = server.core.access.system('updates');
    expect(server.core.access.rule(by, 'updates')).toBe('block');
    expect(server.core.access.rule(by, 'status')).toBe('allow');
  });
  it('still connects plugins and keeps pages', async () => {
    await expect(owner.call('boards.order', { ids: [] })).resolves.toBeDefined();
    await expect(owner.call('updates.rules', { small: 'auto' })).rejects.toThrow();
  });
});
