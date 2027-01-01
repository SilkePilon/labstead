import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAssistant } from '../../src/assistant/index.ts';
import { createMcpModule } from '../../src/mcp/index.ts';
import { parts } from '../../src/parts.ts';
import { startTest, type TestServer, type Visitor } from '../kit/server.ts';

describe('on the real server', () => {
  let server: TestServer;
  let owner: Visitor;
  beforeAll(async () => {
    server = await startTest({}, { parts, modules: [(core) => createAssistant(core), createMcpModule] });
    owner = await server.owner();
    await owner.call('setup.finish', { pages: null });
  }, 90_000);
  afterAll(() => server.clean());

  it('has no chat and no mcp before it is turned on', async () => {
    expect((await owner.post('/api/chat', { text: 'Hi' })).status).toBe(404);
    await expect(owner.call('assistant.models', {})).rejects.toMatchObject({ status: 404 });
    expect(await owner.call('assistant.talks', {})).toEqual([]);
  });
  it('tells when no service is connected', async () => {
    await owner.call('settings.save', { assistant: { on: true } });
    const answer = await owner.post('/api/chat', { text: 'Hi' });
    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ message: 'No AI service is connected. Connect one under Plugins' });
  });
  it('lets an agent in with its token only', async () => {
    const { token, address } = await owner.call('access.agent', {
      name: 'Coder',
      client: 'claude-code',
      level: 'read',
    });
    expect(new URL(address).pathname).toBe('/mcp');
    const refused = await server.visitor().post('/mcp', {});
    expect(refused.status).toBe(401);
    expect(refused.headers.get('www-authenticate')).toMatch(/^Bearer/);
    const client = new Client({ name: 'test', version: '1' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL('/mcp', server.base), {
        requestInit: { headers: { authorization: `Bearer ${token}` } },
      }),
    );
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).toContain('list_issues');
    expect(names).not.toContain('run_action');
    const result = (await client.callTool({ name: 'list_issues', arguments: {} })) as { content: { text: string }[] };
    expect(result.content[0]!.text).toContain('issues');
    await client.close();
  });
});
