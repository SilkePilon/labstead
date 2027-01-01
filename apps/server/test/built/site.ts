import { equal, match, ok } from 'node:assert/strict';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createAssistant } from '../../src/assistant/index.ts';
import { createMcpModule } from '../../src/mcp/index.ts';
import { parts } from '../../src/parts.ts';
import { startTest } from '../kit/server.ts';

const signInAndAgents = async () => {
  const server = await startTest({}, { parts, modules: [(core) => createAssistant(core), createMcpModule] });
  try {
    const owner = await server.owner();
    equal((await owner.boot()).me.name, 'Alex');
    await owner.call('settings.save', { assistant: { on: true } });

    const agent = server.visitor();
    const refused = await agent.post('/mcp', {});
    equal(refused.status, 401);
    match(refused.headers.get('www-authenticate') ?? '', /resource_metadata=/);
    const provider = await agent.fetch('/.well-known/oauth-authorization-server/api/auth');
    ok(((await provider.json()) as { token_endpoint?: string }).token_endpoint);

    const { token } = await owner.call('access.agent', { name: 'Check', client: 'claude', level: 'read' });
    const client = new Client({ name: 'check', version: '1' });
    const requestInit = { headers: { authorization: `Bearer ${token}` } };
    await client.connect(new StreamableHTTPClientTransport(new URL(`${server.base}/mcp`), { requestInit }));
    ok((await client.listTools()).tools.length > 3);
    await client.close();
  } finally {
    await server.clean();
  }
};

export const site = { 'better auth and mcp': signInAndAgents };
