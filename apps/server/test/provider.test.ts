import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, startTest, type TestServer, type Visitor } from './kit/server.ts';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

class Provider {
  person: Record<string, unknown> = {};
  issuer = '';
  secrets: string[] = [];
  private readonly codes = new Map<string, URLSearchParams>();
  private readonly server: Server = createServer((request, response) => {
    const url = new URL(request.url!, this.issuer);
    const json = (value: object) => response.setHeader('content-type', 'application/json').end(JSON.stringify(value));
    if (url.pathname === '/.well-known/openid-configuration')
      return json({
        issuer: this.issuer,
        authorization_endpoint: `${this.issuer}/auth`,
        token_endpoint: `${this.issuer}/token`,
        jwks_uri: `${this.issuer}/keys`,
        id_token_signing_alg_values_supported: ['RS256'],
      });
    if (url.pathname === '/keys')
      return json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'one', alg: 'RS256', use: 'sig' }] });
    let text = '';
    request.on('data', (chunk) => (text += chunk));
    request.on('end', () => {
      const body = new URLSearchParams(text);
      const asked = this.codes.get(body.get('code') ?? '');
      const proof = createHash('sha256')
        .update(body.get('code_verifier') ?? '')
        .digest('base64url');
      if (!asked || proof !== asked.get('code_challenge')) return response.writeHead(400).end('{}');
      this.secrets.push(
        body.get('client_secret') ?? Buffer.from((request.headers.authorization ?? '').slice(6), 'base64').toString(),
      );
      const now = Math.floor(Date.now() / 1000);
      const content = `${part({ alg: 'RS256', kid: 'one' })}.${part({ iss: this.issuer, aud: 'lab', iat: now, exp: now + 60, nonce: asked.get('nonce') ?? undefined, ...this.person })}`;
      json({
        access_token: 'x',
        token_type: 'Bearer',
        expires_in: 60,
        id_token: `${content}.${sign('sha256', Buffer.from(content), privateKey).toString('base64url')}`,
      });
    });
  });
  async start() {
    await new Promise<void>((done) => this.server.listen(0, '127.0.0.1', done));
    this.issuer = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
  stop() {
    this.server.closeAllConnections();
    this.server.close();
  }
  approve(link: string) {
    const asked = new URL(link).searchParams;
    const code = `code-${this.codes.size}`;
    this.codes.set(code, asked);
    return `${asked.get('redirect_uri')}?code=${code}&state=${asked.get('state')}`;
  }
}

describe('a sign-in provider', () => {
  const provider = new Provider();
  let server: TestServer;
  let owner: Visitor;
  const enter = async (person: Record<string, unknown>) => {
    provider.person = person;
    const visitor = server.visitor();
    const { link } = await visitor.call('login.provider', {});
    const back = new URL(provider.approve(link));
    const answer = await visitor.fetch(back.pathname + back.search);
    return { visitor, to: answer.headers.get('location') ?? '', boot: await visitor.boot() };
  };
  beforeAll(async () => {
    await provider.start();
    server = await startTest();
    owner = await server.owner();
    await owner.call('setup.finish', { pages: null });
  });
  afterAll(async () => {
    provider.stop();
    await server.clean();
  });
  const settings = {
    name: 'Pocket ID',
    client: 'lab',
    secret: 'provider-secret-value',
    on: true,
    level: null,
    passwords: true,
  } as const;

  it('is checked and stored without showing the secret', async () => {
    await expect(owner.call('access.setProvider', { ...settings, issuer: 'http://127.0.0.1:1' })).rejects.toThrow(
      'No sign-in provider was found',
    );
    const saved = await owner.call('access.setProvider', { ...settings, issuer: provider.issuer });
    expect(saved).toMatchObject({
      name: 'Pocket ID',
      filled: true,
      redirect: `http://localhost:${server.port}/api/auth/callback/oidc`,
    });
    expect(JSON.stringify(saved) + server.core.settings.state('provider')).not.toContain('provider-secret-value');
    expect(await server.visitor().boot()).toMatchObject({ state: 'login', provider: 'Pocket ID', ways: ['password'] });
  });
  it('lets nobody in who is not known', async () => {
    const { boot, to } = await enter({ sub: '1', email: 'eve@example.com', email_verified: true, name: 'Eve' });
    expect(boot).toMatchObject({ state: 'login' });
    expect(to).toBe('/?error=no_account');
  });
  it('joins by mail only when the mail address is verified', async () => {
    const me = server.core.access.owner()!;
    await owner.call('access.save', { id: me.id, mail: 'Alex@Example.com' });
    expect(
      (await enter({ sub: '2', email: 'alex@example.com', email_verified: false, name: 'Fake' })).boot,
    ).toMatchObject({ state: 'login' });
    expect(
      (await enter({ sub: '3', email: 'alex@example.com', email_verified: true, name: 'Alex' })).boot,
    ).toMatchObject({ me: { id: me.id, level: 'owner' } });
    expect((await enter({ sub: '3', email: 'changed@example.com', email_verified: false })).boot).toMatchObject({
      me: { id: me.id },
    });
    expect(provider.secrets.at(-1)).toContain('provider-secret-value');
  });
  it('accepts an invite by mail and makes new accounts with the chosen level', async () => {
    await owner.call('access.invite', { name: 'Sam', mail: 'sam@example.com', level: 'member' });
    expect(
      (await enter({ sub: '4', email: 'sam@example.com', email_verified: true, name: 'S. Example' })).boot,
    ).toMatchObject({ me: { name: 'Sam', level: 'member' } });
    await owner.call('access.setProvider', {
      ...settings,
      secret: undefined,
      issuer: provider.issuer,
      level: 'guest',
      passwords: false,
    });
    const { boot, visitor } = await enter({ sub: '5', email: 'kim@example.com', email_verified: true, name: 'Kim' });
    expect(boot).toMatchObject({ me: { name: 'Kim', level: 'guest' } });
    await owner.call('access.save', { id: boot.me.id, paused: true });
    expect(await visitor.boot()).toMatchObject({ state: 'login' });
    expect(await enter({ sub: '5', email: 'kim@example.com', email_verified: true, name: 'Kim' })).toMatchObject({
      to: expect.stringMatching(/^\/\?error=paused/),
      boot: { state: 'login' },
    });
  });
  it('keeps the password of the owner as the way back', async () => {
    const visitor = server.visitor();
    expect(await visitor.boot()).toMatchObject({ ways: [] });
    await expect(visitor.call('login.enter', { name: 'Sam', password: PASSWORD })).rejects.toThrow(
      'Sign in with Pocket ID',
    );
    await visitor.call('login.enter', { name: 'Alex', password: PASSWORD });
  });
});
