import { openPlugin } from '@labstead/kit/test';
import { expect, it } from 'vitest';

const open = (limit_remaining: number | null) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { key: 'x' },
    answers: { 'GET https://openrouter.ai/api/v1/key': { data: { label: 'home', limit_remaining } } },
  });

it('shows the credit that is left on the key', async () => {
  await using limited = await open(4.5);
  expect(await limited.test()).toMatchObject({ about: '$4.50 left on this key' });
  await using free = await open(null);
  expect(await free.test()).toEqual({ name: 'OpenRouter' });
});
it('fails when the limit of the key is reached', async () => {
  await using plugin = await open(0);
  await expect(plugin.test()).rejects.toThrow('credit limit');
});
