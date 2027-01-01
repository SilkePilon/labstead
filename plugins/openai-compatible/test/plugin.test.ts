import { openPlugin } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { baseOf } from '../plugin.ts';

const folder = new URL('..', import.meta.url);

it('adds the version only when the address has no path', () => {
  expect(baseOf('http://192.0.2.10:8000')).toBe('/v1');
  expect(baseOf('http://192.0.2.10:8000/')).toBe('/v1');
  expect(baseOf('https://api.example.com/openai/v1')).toBe('');
});
it('reads the list of models', async () => {
  await using plugin = await openPlugin(folder, {
    fields: { address: 'http://192.0.2.10:8000' },
    answers: { 'GET /v1/models': { data: [{ id: 'a' }, { id: 'b' }] } },
  });
  expect(await plugin.test()).toMatchObject({ about: '2 models' });
  expect(await plugin.call('assistant.list')).toBeNull();
});
it('asks the chosen model when there is no list', async () => {
  await using plugin = await openPlugin(folder, {
    fields: { address: 'https://api.example.com/v1', model: 'mine' },
    answers: { 'POST /chat/completions': {} },
  });
  expect(await plugin.test()).toMatchObject({ about: 'mine' });
  expect(plugin.sent[0]!.body).toMatchObject({ model: 'mine', max_tokens: 16 });
  expect(await plugin.call('assistant.list')).toEqual([{ id: 'mine', name: 'mine', for: 'chat' }]);
});
