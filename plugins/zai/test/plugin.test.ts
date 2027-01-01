import { openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { checkService, rows } from '../../_models/test/service.ts';

checkService({
  id: 'zai',
  name: 'Z.ai',
  list: 'https://api.z.ai/api/paas/v4/models',
  chat: 'https://api.z.ai/api/paas/v4/chat/completions',
  models: rows('glm-5.4', 'glm-5.3-flash', 'glm-5.3', 'glm-5', 'glm-4.7', 'glm-5v-turbo'),
  offered: ['glm-5.4', 'glm-5.3', 'glm-5.3-flash'],
  asked: 'glm-5.3-flash',
  prices: { 'glm-5.4': { input: 1.4, output: 4.4, cached: 0.26, estimate: true } },
});
it('uses its own table when there is no list of models', async () => {
  await using plugin = await openPlugin(new URL('..', import.meta.url), {
    fields: { key: 'x' },
    answers: { 'GET https://api.z.ai/api/paas/v4/models': reply(404) },
  });
  expect((await plugin.call('assistant.list'))[0]).toMatchObject({ id: 'glm-5.4', for: 'chat' });
});
