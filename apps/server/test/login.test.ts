import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, Stream, startTest, type TestServer, type Visitor } from './kit/server.ts';

describe('signing in', () => {
  let server: TestServer;
  let owner: Visitor;
  beforeAll(async () => {
    server = await startTest();
  });
  afterAll(() => server.clean());

  it('asks for an owner first and prints the code', async () => {
    const boot = await server.visitor().boot();
    expect(boot).toMatchObject({ state: 'claim', code: false, secure: true, passkeys: true });
    expect(server.lines.join('')).toMatch(/Setup code: [0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}/);
  });
  it('asks a public visitor for the code', async () => {
    const stranger = server.visitor({ 'x-forwarded-for': '203.0.113.9' });
    expect(await stranger.boot()).toMatchObject({ state: 'claim', code: true });
    await expect(stranger.call('login.claim', { name: 'Eve' })).rejects.toThrow('Enter the setup code');
    await expect(stranger.call('login.claim', { name: 'Eve', code: 'AAAA-BBBB-CCCC' })).rejects.toThrow('not correct');
  });
  it('asks for the code when the address is not one of a home', async () => {
    expect(await server.visitor({ host: 'evil.example.com' }).boot()).toMatchObject({ code: true });
    expect(await server.visitor({ host: '192.168.1.5:7456' }).boot()).toMatchObject({
      code: false,
      secure: false,
      passkeys: false,
    });
    expect(
      await server.visitor({ 'x-forwarded-for': '192.168.1.1', 'cf-connecting-ip': '203.0.113.9' }).boot(),
    ).toMatchObject({ code: true });
  });
  it('stays open until the first account has a way to sign in', async () => {
    await server.visitor().call('login.claim', { name: 'Gone' });
    expect(await server.visitor().boot()).toMatchObject({ state: 'claim' });
  });
  it('makes the owner with a password', async () => {
    const visitor = server.visitor();
    const { ticket } = await visitor.call('login.claim', {
      name: 'Alex',
      timeZone: 'America/New_York',
      language: 'en-US',
    });
    expect(await visitor.call('login.ticket', { ticket })).toMatchObject({
      name: 'Alex',
      reason: 'claim',
      ways: ['passkey', 'password'],
    });
    await expect(visitor.call('login.password', { ticket, password: 'short' })).rejects.toThrow('12 characters');
    await visitor.call('login.password', { ticket, password: PASSWORD });
    owner = visitor;
    const boot = await owner.boot();
    expect(boot).toMatchObject({
      state: 'setup',
      me: { name: 'Alex', level: 'owner' },
      settings: { units: { temperature: 'fahrenheit', clock: 12, currency: '$', timeZone: 'America/New_York' } },
    });
    await expect(visitor.call('login.password', { ticket, password: PASSWORD })).rejects.toMatchObject({ status: 410 });
  });
  it('can not be claimed twice', async () => {
    await expect(server.visitor().call('login.claim', { name: 'Eve' })).rejects.toThrow('already has an owner');
  });
  it('finishes the setup', async () => {
    await owner.call('setup.finish', { pages: null });
    expect(await owner.boot()).toMatchObject({ state: 'ready' });
  });
  it('signs in by name, whatever the case', async () => {
    const visitor = server.visitor();
    expect(await visitor.boot()).toMatchObject({ state: 'login', ways: ['password'] });
    await expect(visitor.call('login.enter', { name: 'Alex', password: 'wrong wrong wrong' })).rejects.toThrow(
      'The name or password is not correct',
    );
    await expect(visitor.call('login.enter', { name: 'Nobody', password: PASSWORD })).rejects.toThrow(
      'The name or password is not correct',
    );
    await visitor.call('login.enter', { name: 'aLEX', password: PASSWORD });
    expect(await visitor.boot()).toMatchObject({ state: 'ready' });
    await visitor.call('login.leave', { everywhere: false });
    expect(await visitor.boot()).toMatchObject({ state: 'login' });
    expect(await owner.boot()).toMatchObject({ state: 'ready' });
  });
  it('sets cookies that scripts and other sites can not use', async () => {
    const response = await server.visitor().post('/api/call/login.enter', { name: 'Alex', password: PASSWORD });
    const cookie = response.headers.getSetCookie().find((one) => one.includes('session_token'))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).not.toMatch(/Secure/i);
    const safe = await server
      .visitor({ host: 'home.example.com', 'x-forwarded-proto': 'https' })
      .post('/api/call/login.enter', { name: 'Alex', password: PASSWORD });
    expect(safe.headers.getSetCookie().find((one) => one.includes('session_token'))).toMatch(/^__Secure-.*Secure/i);
  });
  it('slows down guessing', async () => {
    const visitor = server.visitor({ 'x-forwarded-for': '203.0.113.50' });
    const tries = [];
    for (let at = 0; at < 9; at++)
      tries.push(await visitor.post('/api/call/login.enter', { name: 'Guess', password: 'wrong wrong wrong' }));
    expect(tries.map((answer) => answer.status)).toEqual([...Array(8).fill(401), 429]);
    expect(tries[8]!.headers.get('retry-after')).toBeTruthy();
    expect(await tries[8]!.json()).toMatchObject({ message: expect.stringContaining('Try again in') });
  });
  it('invites someone, pauses and resumes', async () => {
    const guest = await server.join(owner, 'Sam', 'member');
    expect(await guest.boot()).toMatchObject({ state: 'ready', me: { name: 'Sam', level: 'member' } });
    const stream = await Stream.open(guest, ['me']);
    await owner.call('access.save', { id: guest.id, paused: true });
    expect(await stream.close()).toBe(true);
    expect(await guest.boot()).toMatchObject({ state: 'login' });
    await expect(guest.call('login.enter', { name: 'Sam', password: PASSWORD })).rejects.toThrow('Access is paused');
    await owner.call('access.save', { id: guest.id, paused: false });
    await guest.call('login.enter', { name: 'Sam', password: PASSWORD });
    await expect(owner.call('access.invite', { name: 'sam', level: 'guest' })).rejects.toThrow('already used');
  });
  it('lets an admin make a login code that replaces the password', async () => {
    const list = await owner.call('access.list', {});
    const sam = list.find((one) => one.name === 'Sam')!;
    const { code } = await owner.call('access.code', { id: sam.id });
    const visitor = server.visitor();
    await visitor.call('login.password', {
      ticket: code.toLowerCase().replaceAll('-', ' '),
      password: 'another long password',
    });
    await expect(server.visitor().call('login.enter', { name: 'Sam', password: PASSWORD })).rejects.toThrow(
      'not correct',
    );
    const me = list.find((one) => one.level === 'owner')!;
    await expect(owner.call('access.code', { id: me.id })).rejects.toThrow('reset-login');
  });
  it('changes the password and keeps one way to sign in', async () => {
    const other = server.visitor();
    await other.call('login.enter', { name: 'Alex', password: PASSWORD });
    await expect(owner.call('access.password', { current: 'nope', next: 'a brand new password' })).rejects.toThrow(
      'current password',
    );
    await owner.call('access.password', { current: PASSWORD, next: 'a brand new password' });
    expect(await other.boot()).toMatchObject({ state: 'login' });
    expect(await owner.boot()).toMatchObject({ state: 'ready' });
    const [method] = await owner.call('access.methods', {});
    expect(method).toMatchObject({ type: 'password', here: true });
    await expect(owner.call('access.forget', { method: method!.id })).rejects.toThrow('last way');
  });
  it('signs out everywhere', async () => {
    const other = server.visitor();
    await other.call('login.enter', { name: 'Alex', password: 'a brand new password' });
    const stream = await Stream.open(other, ['me']);
    await owner.call('login.leave', { everywhere: true });
    expect(await stream.close()).toBe(true);
    expect(await other.boot()).toMatchObject({ state: 'login' });
  });
  it('never writes secrets to the log', () => {
    const log = server.lines.join('');
    for (const secret of [PASSWORD, 'a brand new password', 'session_token']) expect(log).not.toContain(secret);
  });
});
