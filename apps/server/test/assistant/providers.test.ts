import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { chatReader } from '@labstead/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { createAssistant } from '../../src/assistant/index.ts';
import { explain } from '../../src/assistant/loop.ts';
import { migrations } from '../../src/assistant/migrations.ts';
import { baseOf, createModels } from '../../src/assistant/models.ts';
import { shaped } from '../../src/assistant/shape.ts';
import { costOf, createUsage, guessOf } from '../../src/assistant/usage.ts';
import { createHome, type Home } from './home.ts';

const closers: (() => void)[] = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});
interface Seen {
  path: string;
  headers: Record<string, unknown>;
  body: any;
}
const serve = async (answer: (seen: Seen, count: number) => { type?: string; body: string; status?: number }) => {
  const seen: Seen[] = [];
  const server = createServer((request, response) => {
    let text = '';
    request.on('data', (part) => {
      text += part;
    });
    request.on('end', () => {
      const one = { path: request.url!, headers: request.headers, body: text ? JSON.parse(text) : null };
      seen.push(one);
      const { type = 'application/json', body, status = 200 } = answer(one, seen.length);
      response.writeHead(status, { 'content-type': type }).end(body);
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  closers.push(() => server.close());
  return { seen, address: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
};
const at = (home: Home, address: string) => {
  const connection = { id: 'brain-1', plugin: 'brain', name: 'Claude', state: 'connected', fields: { address } };
  const entry = home.plugins.loaded('brain')!.entry;
  entry.connect!.fields.address = { type: 'address' };
  const { connections } = home.plugins;
  home.plugins.connections = () => [...connections().filter((one) => one.id !== 'brain-1'), connection as never];
  return home;
};
const events = (list: object[], named = false) =>
  list
    .map((one) => `${named ? `event: ${(one as { type: string }).type}\n` : ''}data: ${JSON.stringify(one)}\n\n`)
    .join('') + (named ? '' : 'data: [DONE]\n\n');

describe('services', () => {
  it('talks to an address that works like OpenAI, tools included', async () => {
    const { seen, address } = await serve(({ path }, count) => {
      if (path === '/v1/models')
        return { body: JSON.stringify({ data: [{ id: 'nomic-embed-text' }, { id: 'qwen3.5:4b' }] }) };
      const choice = (delta: object, finish_reason: string | null = null) => ({
        id: 'x',
        object: 'chat.completion.chunk',
        created: 1,
        model: 'm',
        choices: [{ index: 0, delta, finish_reason }],
      });
      const call = { index: 0, id: 'c1', type: 'function', function: { name: 'list_issues', arguments: '{}' } };
      return {
        type: 'text/event-stream',
        body:
          count === 2
            ? events([choice({ role: 'assistant', tool_calls: [call] }), choice({}, 'tool_calls')])
            : events([
                choice({ role: 'assistant', content: 'No open issues.' }),
                choice({}, 'stop'),
                {
                  id: 'x',
                  object: 'chat.completion.chunk',
                  created: 1,
                  model: 'm',
                  choices: [],
                  usage: { prompt_tokens: 9, completion_tokens: 3, total_tokens: 12 },
                },
              ]),
      };
    });
    const home = at(createHome({ api: 'openai-compatible' }), address);
    await createAssistant(home).start!(home);
    home.user('alex', 'admin');
    const answer = await home.api.routes.request('/api/chat', {
      method: 'POST',
      body: JSON.stringify({ text: 'Ok?' }),
      headers: { 'x-test': 'alex' },
    });
    const view = chatReader()(await answer.text())!;
    expect(view.turn).toMatchObject({ state: 'done', model: { name: 'qwen3.5:4b' } });
    expect(view.turn.parts.at(-1)).toEqual({ type: 'text', text: 'No open issues.' });
    expect(seen.map((one) => one.path)).toEqual(['/v1/models', '/v1/chat/completions', '/v1/chat/completions']);
    expect(seen[2]!.body.messages.map((one: { role: string }) => one.role)).toEqual([
      'system',
      'user',
      'assistant',
      'tool',
    ]);
    expect(seen[2]!.headers.authorization).toBe('Bearer sk-test');
  });
  it('asks Claude with caching and without settings it refuses', async () => {
    const usage = { input_tokens: 20, cache_read_input_tokens: 4000, cache_creation_input_tokens: 0, output_tokens: 5 };
    const { seen, address } = await serve(({ path }) =>
      path.startsWith('/v1/models')
        ? {
            body: JSON.stringify({
              data: [
                { id: 'claude-next-9', display_name: 'Claude Next 9' },
                { id: 'claude-opus-5-6', display_name: 'Claude Opus 5.6' },
              ],
            }),
          }
        : {
            type: 'text/event-stream',
            body: events(
              [
                {
                  type: 'message_start',
                  message: {
                    id: 'm',
                    type: 'message',
                    role: 'assistant',
                    model: 'claude-opus-5-6',
                    content: [],
                    stop_reason: null,
                    stop_sequence: null,
                    usage,
                  },
                },
                { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
                { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'All fine.' } },
                { type: 'content_block_stop', index: 0 },
                {
                  type: 'message_delta',
                  delta: { stop_reason: 'end_turn', stop_sequence: null },
                  usage: { output_tokens: 5 },
                },
                { type: 'message_stop' },
              ],
              true,
            ),
          },
    );
    const home = at(createHome(), address);
    await createAssistant(home).start!(home);
    const alex = home.user('alex', 'admin');
    const signal = new AbortController().signal;
    expect(
      ((await home.handlers['assistant.models']!({}, alex, signal)) as { name: string }[]).map((one) => one.name),
    ).toEqual(['Claude Opus 5.6', 'Claude Next 9']);
    const answer = await home.api.routes.request('/api/chat', {
      method: 'POST',
      body: JSON.stringify({ text: 'Ok?' }),
      headers: { 'x-test': 'alex' },
    });
    expect(chatReader()(await answer.text())!.turn.state).toBe('done');
    const { body, headers, path } = seen.at(-1)!;
    expect(path).toBe('/v1/messages');
    expect(headers['x-api-key']).toBe('sk-test');
    expect(body).toMatchObject({
      model: 'claude-opus-5-6',
      cache_control: { type: 'ephemeral' },
      output_config: { effort: 'medium' },
    });
    expect(body.system[0].cache_control).toEqual({ type: 'ephemeral' });
    for (const key of ['temperature', 'top_p', 'top_k']) expect(body).not.toHaveProperty(key);
    expect(body.thinking?.type ?? 'adaptive').toBe('adaptive');
    expect(body.tool_choice?.type ?? 'auto').toBe('auto');
    expect(await home.handlers['assistant.usage']!({}, alex, signal)).toMatchObject({
      cached: 4000,
      input: 20,
      output: 5,
    });
  });
  it('reads prices and leaves out models without tools', async () => {
    const { address } = await serve(() => ({
      body: JSON.stringify({
        data: [
          {
            id: 'a/chat',
            name: 'A Chat',
            supported_parameters: ['tools'],
            pricing: { prompt: '0.000002', completion: '0.00001' },
          },
          { id: 'b/plain', name: 'B Plain', supported_parameters: ['seed'] },
        ],
      }),
    }));
    const list = await createModels(at(createHome({ api: 'openai-compatible' }), address)).all();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'brain-1/a/chat', name: 'A Chat', price: { input: 2, output: 10 } });
  });
  it('fills the fields of the connection into the address', () => {
    const home = createHome({ api: 'openai-compatible' });
    const { entry } = home.plugins.loaded('brain')!;
    entry.connect!.fields.region = { type: 'choice', default: 'eu-1' } as never;
    entry.assistant!.address = 'https://api.{region}.example.com/v1';
    expect(createModels(home).door('brain-1')?.address).toBe('https://api.eu-1.example.com/v1');
    entry.assistant!.address = '{address}/api/v1';
    at(home, 'chat.home.example:3000/');
    home.plugins.connection = () => home.plugins.connections().find(({ id }) => id === 'brain-1')!;
    const { address } = createModels(home).door('brain-1')!;
    expect(baseOf(address!)).toBe('http://chat.home.example:3000/api/v1');
  });
  it('tells when nothing is connected', async () => {
    const home = createHome();
    home.plugins.providers = () => [];
    await expect(createModels(home).pick()).rejects.toMatchObject({ status: 409 });
  });
  it('completes addresses', () => {
    expect(baseOf('ollama:11434')).toBe('http://ollama:11434/v1');
    expect(baseOf('https://openrouter.ai/api/v1/')).toBe('https://openrouter.ai/api/v1');
  });
  it('counts cost, carefully when the price is not known', () => {
    const spent = { input: 1e6, cached: 0, written: 0, output: 0 };
    expect(costOf({ paid: true, price: { input: 4, output: 20 } }, spent)).toBe(4);
    expect(costOf({ paid: true, price: null }, spent)).toBe(5);
    expect(costOf({ paid: false, price: null }, spent)).toBe(0);
  });
  it('marks a price that is not from the service, and a service that counts nothing', () => {
    const counted = () => {
      const home = createHome();
      home.db.migrate(migrations);
      return createUsage(home);
    };
    const usage = counted();
    const brain = { connection: 'brain-1', model: 'm', paid: true, price: { input: 1, output: 2 } } as never;
    usage.add(brain, { input: 1e6, cached: 0, written: 0, output: 0 });
    expect(usage.month()).toMatchObject({ cost: 1, exact: true });
    usage.add(brain, guessOf(3e6, 0));
    expect(usage.month()).toMatchObject({ cost: 2, exact: false });
    const other = counted();
    other.add({ ...(brain as object), price: { input: 1, output: 2, estimate: true } } as never, guessOf(0, 0));
    expect(other.month()).toMatchObject({ exact: false });
  });
  it('sends earlier thinking in the field of the service, and leaves out what it refuses', () => {
    const body = {
      model: 'm',
      stream_options: { include_usage: true },
      messages: [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Yes', reasoning_content: 'Hm' },
      ],
    };
    const said = (thinking?: 'reasoning' | 'chunks' | 'none') => (shaped(body, { thinking }).messages as object[])[1];
    expect(said()).toEqual({ role: 'assistant', content: 'Yes', reasoning_content: 'Hm' });
    expect(said('reasoning')).toEqual({ role: 'assistant', content: 'Yes', reasoning: 'Hm' });
    expect(said('none')).toEqual({ role: 'assistant', content: 'Yes' });
    expect(said('chunks')).toEqual({
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: [{ type: 'text', text: 'Hm' }] },
        { type: 'text', text: 'Yes' },
      ],
    });
    const other = shaped(body, { body: { stream_options: null, reasoning_effort: 'low' } });
    expect(other).not.toHaveProperty('stream_options');
    expect(other).toMatchObject({ model: 'm', reasoning_effort: 'low' });
  });
  it.each([
    [401, '{"message":"Wrong API Key","code":"wrong_api_key"}', 'refused the key'],
    [
      400,
      '{"error":"Incorrect API key provided. You can obtain an API key from https://console.x.ai."}',
      'refused the',
    ],
    [402, '{"error":{"message":"Insufficient Balance"}}', 'credit at'],
    [412, '{"error":{"message":"Account is suspended"}}', 'credit at'],
    [429, '{"error":{"code":"1113","message":"Insufficient balance or no resource package."}}', 'credit at'],
    [429, '{"error":{"type":"exceeded_current_quota_error","message":"Token quota is insufficient"}}', 'credit at'],
    [400, '{"error":{"code":"Arrearage","message":"Access denied"}}', 'credit at'],
    [
      429,
      '{"error":{"message":"Rate limit reached. Upgrade at https://console.groq.com/settings/billing"}}',
      'too many',
    ],
    [429, '{"error":{"code":"1302","message":"Rate limit reached for requests"}}', 'too many questions'],
    [403, '{"error":{"message":"model is not allowed by the model access policy"}}', 'may not use Small'],
    [503, '{"error":{"message":"overloaded"}}', 'has a problem right now'],
  ])('explains status %i with %s', (statusCode, responseBody, words) => {
    const error = Object.assign(new Error('Refused'), { statusCode, responseBody });
    expect(explain(error, { provider: 'Service', name: 'Small' })).toContain(words);
    expect(explain({ lastError: error }, { provider: 'Service', name: 'Small' })).toContain(words);
  });
  it('explains a fault inside the stream', () => {
    const say = (text: string) => explain(new Error(text), { provider: 'Service', name: 'Small' });
    expect(say('insufficient balance (1008)')).toContain('credit at');
    expect(say('Rate limit reached for requests')).toContain('too many questions');
  });
  it('never shows raw faults', () => {
    expect(explain(new Error('secret sk-123 broke'), { provider: 'Claude', name: 'Opus' })).toBe(
      'Claude returned an error.',
    );
  });
});
