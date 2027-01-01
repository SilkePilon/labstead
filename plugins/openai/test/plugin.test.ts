import { openPlugin } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { cheapest } from '../plugin.ts';

it('asks a small text model one short question', async () => {
  const data = [
    { id: 'gpt-6-astra', created: 3 },
    { id: 'gpt-6-luna', created: 2 },
    { id: 'gpt-realtime-2', created: 9 },
    { id: 'text-embedding-3-small', created: 1 },
  ];
  await using plugin = await openPlugin(new URL('..', import.meta.url), {
    fields: { key: 'x' },
    answers: { 'GET https://api.openai.com/v1/models': { data }, 'POST https://api.openai.com/v1/responses': {} },
  });
  expect(await plugin.test()).toMatchObject({ name: 'OpenAI' });
  expect(plugin.changes[0]!.body).toMatchObject({ model: 'gpt-6-luna', store: false });
});
it('never picks a model for sound or images', () => {
  expect(cheapest(['gpt-audio-mini', 'gpt-image-2', 'dall-e-3'])).toBeUndefined();
  expect(cheapest(['gpt-6-astra'])).toBe('gpt-6-astra');
});
