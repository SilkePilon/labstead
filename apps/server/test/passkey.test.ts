import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Authenticator } from './kit/authenticator.ts';
import { PASSWORD, startTest, type TestServer, type Visitor } from './kit/server.ts';

const HOME = 'https://home.example.com';
const proxied = { host: 'home.example.com', 'x-forwarded-proto': 'https', 'x-forwarded-for': '203.0.113.7' };

describe('passkeys', () => {
  let server: TestServer;
  let owner: Visitor;
  const key = new Authenticator();
  beforeAll(async () => {
    server = await startTest();
  });
  afterAll(() => server.clean());

  it('claims a site with the code and a passkey, behind a proxy', async () => {
    owner = server.visitor(proxied);
    expect(await owner.boot()).toMatchObject({ state: 'claim', code: true, secure: true, passkeys: true });
    const code = /Setup code: (\S+)/.exec(server.lines.join(''))![1]!;
    const { ticket } = await owner.call('login.claim', { name: 'Alex', code });
    const { options, response } = await key.register(owner, HOME, ticket);
    expect(options).toMatchObject({ rp: { id: 'home.example.com' }, user: { name: 'Alex', displayName: 'Alex' } });
    expect(response.status).toBe(200);
    expect(await owner.boot()).toMatchObject({ state: 'setup', me: { name: 'Alex', level: 'owner' } });
    expect((await owner.call('access.list', {}))[0]).toMatchObject({ via: 'Passkey' });
  });
  it('uses a ticket once', async () => {
    await expect(new Authenticator().register(server.visitor(proxied), HOME, 'AAAA-BBBB-CCCC-DDDD')).rejects.toThrow(
      'This link has expired',
    );
  });
  it('signs in with it', async () => {
    const visitor = server.visitor(proxied);
    expect(await visitor.boot()).toMatchObject({ state: 'login', ways: ['passkey'] });
    expect((await key.enter(visitor, HOME)).status).toBe(200);
    expect(await visitor.boot()).toMatchObject({ me: { name: 'Alex' } });
  });
  it('refuses another origin and another key', async () => {
    const stolen = server.visitor(proxied);
    expect((await key.enter(stolen, 'https://evil.example.net')).status).toBe(403);
    expect((await new Authenticator().enter(server.visitor(proxied), HOME)).status).toBe(401);
  });
  it('asks for an admin on an address that is not known', async () => {
    const other = server.visitor({ ...proxied, host: 'new.example.com' });
    expect(await other.boot()).toMatchObject({ state: 'login', ways: ['password'] });
    await owner.call('access.password', { next: PASSWORD });
    await other.call('login.enter', { name: 'Alex', password: PASSWORD });
    expect(await other.boot()).toMatchObject({ state: 'address', host: 'new.example.com', me: { name: 'Alex' } });
    for (const path of ['/api/live', '/api/read/boards']) expect((await other.fetch(path)).status).toBe(403);
    await expect(other.call('access.list', {})).rejects.toThrow('not known yet');
    await other.call('access.address', { host: 'new.example.com', allowed: true });
    expect(await other.boot()).toMatchObject({ state: 'setup' });
    expect((await owner.call('access.addresses', {})).map((one) => one.host)).toEqual([
      'home.example.com',
      'new.example.com',
    ]);
  });
  it('adds a passkey for another address and shows where each one works', async () => {
    const other = server.visitor({ ...proxied, host: 'new.example.com' });
    await other.call('login.enter', { name: 'Alex', password: PASSWORD });
    const second = new Authenticator();
    expect((await second.register(other, 'https://new.example.com')).response.status).toBe(200);
    expect(await server.visitor({ ...proxied, host: 'new.example.com' }).boot()).toMatchObject({
      ways: ['passkey', 'password'],
    });
    const methods = await owner.call('access.methods', {});
    expect(methods.map(({ type, host, here }) => [type, host, here])).toEqual([
      ['passkey', 'home.example.com', true],
      ['passkey', 'new.example.com', false],
      ['password', undefined, true],
    ]);
    await owner.call('access.forget', { method: methods[1]!.id });
    expect(
      (await second.enter(server.visitor({ ...proxied, host: 'new.example.com' }), 'https://new.example.com')).status,
    ).toBe(401);
  });
  it('registers the invited person, also in the browser of the admin', async () => {
    const { link } = await owner.call('access.invite', { name: 'Sam', level: 'member' });
    expect(link).toMatch(/^https:\/\/home\.example\.com\/#enter\//);
    const samKey = new Authenticator();
    const { response } = await samKey.register(owner, HOME, link.split('/').pop()!);
    expect(response.status).toBe(200);
    expect(await owner.boot()).toMatchObject({ me: { name: 'Sam', level: 'member' } });
    const list = server.core.auth.people.passkeys(server.core.access.owner()!.id);
    expect(list).toHaveLength(1);
  });
  it('offers only a password on a plain address', async () => {
    const plain = server.visitor({ host: '192.168.1.20:7456' });
    expect(await plain.boot()).toMatchObject({ state: 'login', secure: false, passkeys: false, ways: ['password'] });
    const { headers } = await plain.post('/api/call/login.enter', { name: 'Alex', password: PASSWORD });
    expect(headers.getSetCookie().join()).not.toContain('Secure');
    expect(await plain.boot()).toMatchObject({ me: { name: 'Alex' } });
  });
});
