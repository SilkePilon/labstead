import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTest, type TestServer, type Visitor } from './kit/server.ts';

const BACK = 'http://127.0.0.1:33418/callback';

describe('agents that sign in with the browser', () => {
  let server: TestServer;
  let owner: Visitor;
  let origin: string;
  const verifier = randomBytes(32).toString('base64url');
  const seen: string[] = [];

  const register = async (agent: Visitor) => {
    const answer = await agent.post('/api/auth/oauth2/register', {
      client_name: 'Claude Code',
      redirect_uris: [BACK],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    });
    return ((await answer.json()) as { client_id: string }).client_id;
  };
  const authorize = (client: string) =>
    `/api/auth/oauth2/authorize?${new URLSearchParams({ response_type: 'code', client_id: client, redirect_uri: BACK, scope: 'lab offline_access', state: 'abc', resource: `${origin}/mcp`, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })}`;
  const form = (agent: Visitor, body: Record<string, string>) =>
    agent.fetch('/api/auth/oauth2/token', {
      method: 'POST',
      body: new URLSearchParams(body).toString(),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });

  beforeAll(async () => {
    server = await startTest(
      {},
      {
        modules: [
          (core) => ({
            name: 'mcp',
            start: () =>
              void core.api.routes.post('/mcp', async (c) => c.json({ who: (await core.api.who(c.req.raw))!.me.name })),
          }),
        ],
      },
    );
    owner = await server.owner();
    origin = `http://localhost:${server.port}`;
  });
  afterAll(() => server.clean());

  it('finds out how to sign in', async () => {
    const agent = server.visitor();
    const refused = await agent.post('/mcp', {});
    expect(refused.status).toBe(401);
    const metadata = /resource_metadata="([^"]+)"/.exec(refused.headers.get('www-authenticate')!)![1]!;
    const resource = (await (await agent.fetch(new URL(metadata).pathname)).json()) as {
      resource: string;
      authorization_servers: string[];
    };
    expect(resource).toMatchObject({ resource: `${origin}/mcp`, authorization_servers: [`${origin}/api/auth`] });
    const provider = await (await agent.fetch('/.well-known/oauth-authorization-server/api/auth')).json();
    expect(provider).toMatchObject({
      registration_endpoint: `${origin}/api/auth/oauth2/register`,
      code_challenge_methods_supported: ['S256'],
    });
  });
  it('gets the access that was chosen, and loses it at once', async () => {
    const agent = server.visitor();
    const client = await register(agent);
    await owner.call('access.expect', { client: 'claude', level: 'propose', marks: { jobs: 'allow' } });
    const asked = await owner.fetch(authorize(client));
    expect(asked.status).toBe(302);
    const page = new URL(asked.headers.get('location')!, origin);
    expect(page.pathname).toBe('/agent');
    const query = page.search;
    expect(await owner.call('access.request', { query })).toMatchObject({
      name: 'Claude Code',
      address: '127.0.0.1:33418',
      known: null,
      level: 'propose',
      marks: { jobs: 'allow' },
    });
    const { link, account } = await owner.call('access.answer', { query, yes: true, name: 'Claude on laptop' });
    expect(account).toMatchObject({
      name: 'Claude on laptop',
      kind: 'agent',
      level: 'propose',
      marks: { jobs: 'allow' },
      logo: 'claude',
    });
    const back = new URL(link);
    expect(back.origin + back.pathname).toBe(BACK);
    const answer = await form(agent, {
      grant_type: 'authorization_code',
      code: back.searchParams.get('code')!,
      redirect_uri: BACK,
      client_id: client,
      code_verifier: verifier,
      resource: `${origin}/mcp`,
    });
    const tokens = (await answer.json()) as { access_token: string; refresh_token: string };
    expect(answer.status).toBe(200);
    seen.push(tokens.access_token, tokens.refresh_token);
    const signed = server.visitor({ authorization: `Bearer ${tokens.access_token}` });
    expect(await (await signed.post('/mcp', {})).json()).toEqual({ who: 'Claude on laptop' });
    const fresh = await form(agent, {
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token,
      client_id: client,
      resource: `${origin}/mcp`,
    });
    expect(fresh.status).toBe(200);

    await owner.call('access.save', { id: account!.id, paused: true });
    expect((await signed.post('/mcp', {})).status).toBe(401);
    await owner.call('access.save', { id: account!.id, paused: false });
    expect((await signed.post('/mcp', {})).status).toBe(200);
    await owner.call('access.remove', { id: account!.id });
    expect((await signed.post('/mcp', {})).status).toBe(401);
    const last = (await fresh.json()) as { refresh_token: string };
    expect(
      (await form(agent, { grant_type: 'refresh_token', refresh_token: last.refresh_token, client_id: client })).status,
    ).toBeGreaterThanOrEqual(400);
  });
  it('lets nobody without that right connect an agent', async () => {
    const member = await server.join(owner, 'Sam', 'member');
    const client = await register(server.visitor());
    const asked = await member.fetch(authorize(client));
    const query = new URL(asked.headers.get('location')!, origin).search;
    await expect(member.call('access.answer', { query, yes: true })).rejects.toThrow('not allowed to manage access');
    expect((await member.post('/api/auth/oauth2/consent', { accept: true, oauth_query: query.slice(1) })).status).toBe(
      404,
    );
  });
  it('tells the agent when it was declined', async () => {
    const client = await register(server.visitor());
    const asked = await owner.fetch(authorize(client));
    const query = new URL(asked.headers.get('location')!, origin).search;
    const { link, account } = await owner.call('access.answer', { query, yes: false });
    expect(account).toBeNull();
    expect(new URL(link).searchParams.get('error')).toBe('access_denied');
  });
  it('asks for a token on a plain address', async () => {
    const refused = await server.visitor({ host: '192.168.1.20:7456' }).post('/mcp', {});
    expect(refused.status).toBe(401);
    expect(await refused.json()).toMatchObject({ error: { message: expect.stringContaining('token') } });
  });
  it('keeps tokens out of the database', () => {
    const all = JSON.stringify(
      ['auth_oauth_access_tokens', 'auth_oauth_refresh_tokens'].map((table) =>
        server.core.db.all(`SELECT * FROM ${table}`),
      ),
    );
    for (const token of seen) expect(all).not.toContain(token);
  });
});
