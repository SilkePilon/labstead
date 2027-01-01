import { openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';

const folder = new URL('..', import.meta.url);
const host = 'https://generativelanguage.googleapis.com/v1beta';
const generate = ['generateContent'];

it('asks a small text model one short question', async () => {
  const models = [
    { name: 'models/gemini-3.7-flash', supportedGenerationMethods: generate },
    { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: generate },
    { name: 'models/gemini-3.8-flash-lite-tts', supportedGenerationMethods: generate },
    { name: 'models/gemini-embedding-1', supportedGenerationMethods: ['embedContent'] },
  ];
  await using plugin = await openPlugin(folder, {
    fields: { key: 'x' },
    answers: {
      [`GET ${host}/models`]: { models },
      [`POST ${host}/models/gemini-3.5-flash-lite:generateContent`]: {},
    },
  });
  expect(await plugin.test()).toMatchObject({ name: 'Gemini' });
});
it('calls a wrong key a wrong key', async () => {
  const error = {
    error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' },
  };
  await using plugin = await openPlugin(folder, {
    fields: { key: 'x' },
    answers: { [`GET ${host}/models`]: reply(400, error) },
  });
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
});
