import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { describe, expect, it } from 'vitest';
import { createMcpModule } from '../../src/mcp/index.ts';
import { createHome, type Home } from './home.ts';

const connect = async (home: Home, token: string, legacy = false) => {
  const client = new Client(
    { name: 'test', version: '1' },
    legacy ? { versionNegotiation: { mode: 'legacy' } } : { versionNegotiation: { mode: { pin: '2026-07-28' } } },
  );
  const transport = new StreamableHTTPClientTransport(new URL('http://home.example/mcp'), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
    fetch: async (url, init) => home.api.routes.request(String(url), init as RequestInit),
  });
  await client.connect(transport);
  return client;
};
const setup = async () => {
  const home = createHome();
  const part = createMcpModule(home);
  await part.start!(home);
  return { home, part };
};
const textOf = (result: unknown) => (result as { content: { text: string }[] }).content[0]!.text;

describe('mcp', () => {
  it.each([false, true])('serves tools by account, older clients too (%s)', async (legacy) => {
    const { home } = await setup();
    home.agent('reader', 'read');
    home.agent('coder', 'full');
    const reader = await connect(home, 'reader', legacy);
    const names = async (client: Client) => (await client.listTools()).tools.map((tool) => tool.name);
    expect(await names(reader)).not.toContain('run_action');
    const coder = await connect(home, 'coder', legacy);
    const list = (await coder.listTools()).tools;
    expect(list.find((tool) => tool.name === 'run_action')?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
    });
    expect(list.find((tool) => tool.name === 'list_items')?.inputSchema).toMatchObject({
      type: 'object',
      required: ['kind'],
    });
    expect(list.map((tool) => tool.name)).not.toContain('show_widget');
    expect(coder.getInstructions()).toContain('app: One app');
    const result = await coder.callTool({ name: 'list_items', arguments: { kind: 'app', filter: 'state is down' } });
    expect(textOf(result)).toContain('immich | Immich | down');
    const done = await coder.callTool({
      name: 'run_action',
      arguments: { action: 'restart', kind: 'app', id: 'jellyfin' },
    });
    expect(textOf(done)).toContain('Done: Restart Jellyfin');
    expect(home.acted).toMatchObject([{ action: 'restart', by: 'coder' }]);
    await expect(
      reader.callTool({ name: 'run_action', arguments: { action: 'restart', kind: 'app', id: 'jellyfin' } }),
    ).rejects.toThrow();
    expect(home.acted).toHaveLength(1);
  });
  it('follows a change of the account at once', async () => {
    const { home } = await setup();
    home.agent('coder', 'full', { apps: ['jellyfin'] });
    const client = await connect(home, 'coder');
    expect(textOf(await client.callTool({ name: 'list_items', arguments: { kind: 'app' } }))).not.toContain('immich');
    (home.access as unknown as { change(id: string, change: object): void }).change('coder', { level: 'read' });
    expect(
      (await client.listTools({}, { cacheMode: 'refresh' } as never)).tools.map((tool) => tool.name),
    ).not.toContain('run_action');
  });
  it('only answers agents, and only when it is on', async () => {
    const { home, part } = await setup();
    home.user('alex', 'admin');
    const ask = (token?: string) =>
      home.api.routes.request('/mcp', {
        method: 'POST',
        body: '{}',
        headers: token ? { authorization: `Bearer ${token}` } : {},
      });
    expect((await ask()).status).toBe(401);
    expect((await ask('alex')).status).toBe(403);
    expect(part.loaded()).toBe(false);
    home.put_({ on: false });
    expect((await ask('alex')).status).toBe(404);
  });
});
