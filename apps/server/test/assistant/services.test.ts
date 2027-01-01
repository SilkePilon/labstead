import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { chatReader } from '@labstead/protocol';
import type { AssistantApi } from '@labstead/sdk';
import { afterAll, describe, expect, it } from 'vitest';
import { createAssistant } from '../../src/assistant/index.ts';
import { createHome } from './home.ts';

type Row = Record<string, any>;
interface Habit {
  think?: 'reasoning_content' | 'reasoning' | 'chunks';
  refuses?: (body: Row) => string | undefined;
  silent?: boolean;
}
const spoken = (body: Row) => (body.messages as Row[]).filter(({ role }) => role === 'assistant');
const only =
  (...allowed: string[]) =>
  (row: Row) =>
    Object.keys(row).find((name) => !allowed.includes(name));
const mistralBody = only(
  ...['model', 'messages', 'max_tokens', 'stream', 'tools', 'tool_choice', 'temperature', 'reasoning_effort'],
);
const mistralSaid = only('role', 'content', 'tool_calls', 'prefix');
const groqSaid = only('role', 'content', 'tool_calls', 'name', 'reasoning');
const wants = (name: string, value: unknown) => (body: Row) =>
  JSON.stringify(body[name]) === JSON.stringify(value) ? undefined : `${name} is wrong`;

const habits: Record<string, Habit> = {
  mistral: { think: 'chunks', refuses: (body) => mistralBody(body) ?? spoken(body).map(mistralSaid).find(Boolean) },
  groq: { think: 'reasoning', refuses: (body) => spoken(body).map(groqSaid).find(Boolean) },
  deepseek: { refuses: wants('thinking', { type: 'disabled' }) },
  xai: { think: 'reasoning_content' },
  together: { think: 'reasoning_content' },
  cerebras: { think: 'reasoning' },
  fireworks: { think: 'reasoning_content' },
  cohere: { refuses: (body) => (body.stream_options ? 'stream_options' : undefined), silent: true },
  huggingface: { think: 'reasoning' },
  nvidia: { think: 'reasoning_content' },
  moonshot: { think: 'reasoning_content', refuses: wants('reasoning_effort', 'low') },
  zai: { think: 'reasoning_content', refuses: wants('reasoning_effort', 'low') },
  qwen: { think: 'reasoning_content' },
  minimax: { think: 'reasoning_content', refuses: wants('max_tokens', 16_000) },
  bedrock: { think: 'reasoning' },
};

const closers: (() => void)[] = [];
afterAll(() => {
  for (const close of closers.splice(0)) close();
});
const chunk = (delta: object, finish_reason: string | null = null, more = {}) => ({
  id: 'x',
  object: 'chat.completion.chunk',
  created: 1,
  model: 'm',
  choices: [{ index: 0, delta, finish_reason }],
  ...more,
});
const thought = (think: Habit['think']) => {
  if (!think) return [];
  const text = 'Looking first.';
  return think === 'chunks'
    ? [chunk({ content: [{ type: 'thinking', thinking: [{ type: 'text', text }] }] })]
    : [chunk({ [think]: text })];
};
const called = (args: string, first: boolean) => ({
  tool_calls: [
    {
      index: 0,
      ...(first ? { id: 'call12345', type: 'function' } : {}),
      function: { ...(first ? { name: 'list_issues' } : {}), arguments: args },
    },
  ],
});
const serve = async ({ think, refuses, silent }: Habit) => {
  const bodies: Row[] = [];
  const server = createServer(async (request, response) => {
    let text = '';
    for await (const part of request) text += part;
    const body = JSON.parse(text) as Row;
    bodies.push(body);
    const fault = refuses?.(body);
    if (fault) {
      response
        .writeHead(422, { 'content-type': 'application/json' })
        .end(JSON.stringify({ error: { message: fault } }));
      return;
    }
    const usage = silent ? {} : { usage: { prompt_tokens: 90, completion_tokens: 10, total_tokens: 100 } };
    const list =
      body.messages.at(-1).role === 'tool'
        ? [chunk({ content: 'No open ' }), chunk({ content: 'issues.' }), chunk({}, 'stop', usage)]
        : [...thought(think), chunk(called('{', true)), chunk(called('}', false)), chunk({}, 'tool_calls', usage)];
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const one of list) response.write(`data: ${JSON.stringify(one)}\n\n`);
    response.end('data: [DONE]\n\n');
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  closers.push(() => server.close());
  return { bodies, address: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` };
};
const entryOf = async (id: string): Promise<AssistantApi> => {
  const path = new URL(`../../../../plugins/${id}/plugin.ts`, import.meta.url).href;
  const { default: plugin } = (await import(path)) as { default: { assistant: AssistantApi } };
  return plugin.assistant;
};

describe.concurrent('services that work like OpenAI', () => {
  it.each(Object.keys(habits))('%s answers two questions with a tool', async (id) => {
    const habit = habits[id]!;
    const { bodies, address } = await serve(habit);
    const { thinking, body } = await entryOf(id);
    const home = createHome({ api: 'openai-compatible', models: [{ id: 'm', name: 'M', for: 'chat' }] });
    Object.assign(home.plugins.loaded('brain')!.entry.assistant!, { address, thinking, body });
    await createAssistant(home).start!(home);
    const alex = home.user('alex', 'admin');
    const ask = async (text: string, talk?: string) => {
      const answer = await home.api.routes.request('/api/chat', {
        method: 'POST',
        body: JSON.stringify({ text, ...(talk ? { talk } : {}) }),
        headers: { 'x-test': 'alex' },
      });
      return chatReader()(await answer.text())!;
    };
    const first = await ask('Ok?');
    expect(first.turn).toMatchObject({ state: 'done' });
    expect(first.turn.parts.at(-1)).toEqual({ type: 'text', text: 'No open issues.' });
    expect(spoken(bodies[1]!)[0]!.tool_calls[0].function).toEqual({ name: 'list_issues', arguments: '{}' });
    expect((await ask('And now?', first.talk)).turn.state).toBe('done');
    expect(bodies).toHaveLength(4);
    const usage = await home.handlers['assistant.usage']!({}, alex, new AbortController().signal);
    expect(usage).toMatchObject({ exact: false });
    expect((usage as Row).cost).toBeGreaterThan(0);
  });
});
