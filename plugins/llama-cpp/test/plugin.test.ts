import { type Answers, fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';

const answers = await fixture(new URL('fixtures/b13880.json', import.meta.url));
const open = (more: Answers = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { address: 'http://192.0.2.10:8080', key: 'test' },
    answers: { ...answers, ...more },
  });
const props = (n_ctx: number, tools: boolean) => ({
  default_generation_settings: { n_ctx },
  chat_template_caps: { supports_tools: tools, supports_tool_calls: tools },
});

it('offers the model of a real server', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'llama.cpp', about: '1 model' });
  expect(await plugin.call('assistant.list')).toEqual([{ id: '/models/qwen3.gguf', name: 'qwen3', for: 'fast' }]);
});
it('warns about a short context and leaves out a model without tools', async () => {
  await using short = await open({ 'GET /props': props(4096, true) });
  expect(await short.test()).toMatchObject({ about: 'Set the context to 16,000 or more, now it is 4096' });
  await using plain = await open({ 'GET /props': props(16384, false) });
  await expect(plain.test()).rejects.toThrow('no model that can use tools');
});
it('lists all models of a router, without ones for sound', async () => {
  const model = (id: string, output_modalities = ['text']) => ({ id, architecture: { output_modalities }, meta: null });
  const data = [model('ggml-org/big-27b-GGUF:Q4_K_M'), model('ggml-org/small-4b-GGUF'), model('voice', ['audio'])];
  await using plugin = await open({ 'GET /v1/models': { data } });
  expect(await plugin.test()).toMatchObject({ about: '2 models' });
});
it('says when the key is missing', async () => {
  const body = { error: { message: 'Invalid API Key', type: 'authentication_error', code: 401 } };
  await using plugin = await open({ 'GET /v1/models': reply(401, body) });
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
});
