import { type Answers, openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';

const info = (model_name: string, model_info = {}) => ({ model_name, litellm_params: {}, model_info });
const data = [
  info('large', {
    mode: 'chat',
    supports_function_calling: true,
    input_cost_per_token: 0.000002,
    output_cost_per_token: 0.00001,
    cache_read_input_token_cost: 0.0000002,
  }),
  info('large', { mode: 'chat' }),
  info('home-7b', { mode: 'chat', supports_function_calling: null, input_cost_per_token: null }),
  info('plain', { mode: 'chat', supports_function_calling: false }),
  info('vectors', { mode: 'embedding' }),
  info('openai/*', {}),
];
const open = (more: Answers = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { address: 'http://192.0.2.10:4000', key: 'sk-test' },
    answers: { 'GET /model/info': { data }, ...more },
  });

it('offers every chat model once, with the price of LiteLLM', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'LiteLLM', about: '2 models' });
  expect(await plugin.call('assistant.list')).toEqual([
    { id: 'large', name: 'large', for: 'chat', price: { input: 2, output: 10, cached: 0.2 } },
    { id: 'home-7b', name: 'home-7b', for: 'chat' },
  ]);
});
it('says what is wrong', async () => {
  const body = { error: { message: 'Authentication Error, Invalid proxy server token passed', code: '401' } };
  await using locked = await open({ 'GET /model/info': reply(401, body) });
  await expect(locked.test()).rejects.toMatchObject({ code: 'login' });
  await using empty = await open({ 'GET /model/info': { data: [] } });
  await expect(empty.test()).rejects.toThrow('for this key');
});
