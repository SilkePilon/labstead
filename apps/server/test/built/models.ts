import { equal, ok } from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Brain, Door } from '../../src/assistant/models.ts';
import { openModel } from '../../src/assistant/providers.ts';

const ask = (api: Brain['api']) => async () => {
  const paths: string[] = [];
  const server = createServer((request, response) => {
    paths.push(request.url ?? '');
    request.resume();
    response.writeHead(400, { 'content-type': 'application/json' }).end('{"error":{"message":"made-up answer"}}');
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  try {
    const { port } = server.address() as AddressInfo;
    const door: Door = { api, address: `http://127.0.0.1:${port}`, key: 'made-up-key' };
    const brain = { api, model: 'made-up-model', price: null, paid: false } as Brain;
    const { model } = await openModel(brain, door, 'talk', 'low');
    const { APICallError, generateText } = await import('ai');
    const fault = await generateText({ model, prompt: 'Hello', maxRetries: 0 }).catch((error: Error) => error);
    ok(APICallError.isInstance(fault) && fault.responseBody?.includes('made-up answer'), `Unexpected answer: ${fault}`);
    equal(paths.length, 1);
  } finally {
    server.close();
  }
};

export const models = {
  'ai anthropic': ask('anthropic'),
  'ai openai': ask('openai'),
  'ai google': ask('google'),
  'ai compatible': ask('openai-compatible'),
};
