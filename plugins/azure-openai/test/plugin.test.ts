import { openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';

const chat = 'POST https://home.openai.azure.com/openai/v1/responses';
const open = (fields = {}, answers = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { address: 'https://home.openai.azure.com', key: 'x', model: 'gpt-6.2-sol, mine', ...fields },
    answers: { [chat]: {}, ...answers },
  });

it('offers the deployments and knows the price when the name is the one of the model', async () => {
  await using plugin = await open();
  expect(await plugin.call('assistant.list')).toEqual([
    {
      id: 'gpt-6.2-sol',
      name: 'GPT-6.2 Sol',
      for: 'chat',
      price: { input: 2, output: 10, cached: 0.1, estimate: true },
    },
    { id: 'mine', name: 'mine', for: 'chat' },
  ]);
  expect(await plugin.test()).toMatchObject({ about: '2 models' });
  expect(plugin.sent[0]!.body).toMatchObject({ model: 'gpt-6.2-sol', store: false });
});
it('says what is wrong', async () => {
  const body = {
    error: { code: '401', message: 'Access denied due to invalid subscription key or wrong API endpoint.' },
  };
  await using wrong = await open({}, { [chat]: reply(401, body) });
  await expect(wrong.test()).rejects.toMatchObject({ code: 'login' });
  await using gone = await open({}, { [chat]: reply(404, { error: { code: 'DeploymentNotFound' } }) });
  await expect(gone.test()).rejects.toThrow('no deployment with this name');
  await using path = await open({ address: 'https://home.openai.azure.com/openai/v1' });
  await expect(path.test()).rejects.toThrow('without a path');
});
