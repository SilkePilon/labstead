import { type Answers, openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';

const chat = 'POST /v1/chat/completions';
const open = (more: Answers = {}, max_model_len = 32768) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { address: 'http://192.0.2.10:8000' },
    answers: {
      'GET /v1/models': { object: 'list', data: [{ id: 'Qwen/Qwen3-32B', owned_by: 'vllm', max_model_len }] },
      'GET /version': { version: '0.20.1' },
      [chat]: {},
      ...more,
    },
  });

it('connects when the server can use tools', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'vLLM', version: '0.20.1', about: '1 model' });
  expect(plugin.changes[0]!.body).toMatchObject({ model: 'Qwen/Qwen3-32B', max_tokens: 1 });
  expect(await plugin.call('assistant.list')).toEqual([{ id: 'Qwen/Qwen3-32B', name: 'Qwen3-32B', for: 'chat' }]);
});
it('says how to start the server with tools', async () => {
  const message = '"auto" tool choice requires --enable-auto-tool-choice and --tool-call-parser to be set';
  await using plugin = await open({ [chat]: reply(400, { error: { message, type: 'BadRequestError', code: 400 } }) });
  await expect(plugin.test()).rejects.toThrow('Start it with --enable-auto-tool-choice');
});
it('warns about a short context and a missing key', async () => {
  await using short = await open({}, 4096);
  expect(await short.test()).toMatchObject({ about: 'Set the context to 16,000 or more, now it is 4096' });
  await using locked = await open({ 'GET /v1/models': reply(401, { error: 'Unauthorized' }) });
  await expect(locked.test()).rejects.toMatchObject({ code: 'login' });
});
