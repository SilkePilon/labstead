import { type Answers, openPlugin } from '@labstead/kit/test';
import { expect, it } from 'vitest';

const facts = { result: 'KoboldCpp', version: '1.120', protected: false, llm: true, jinja: true };
const open = (more: Answers = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { address: 'http://192.0.2.10:5001' },
    answers: {
      'GET /api/extra/version': facts,
      'GET /v1/models': { object: 'list', data: [{ id: 'koboldcpp/Big-27B-Q4_K_M', owned_by: 'koboldcpp' }] },
      'GET /api/extra/true_max_context_length': { value: 16384 },
      ...more,
    },
  });

it('offers the loaded model', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'KoboldCpp', version: '1.120', about: '1 model' });
  expect(await plugin.call('assistant.list')).toMatchObject([{ id: 'koboldcpp/Big-27B-Q4_K_M' }]);
});
it('says what is missing', async () => {
  await using short = await open({ 'GET /api/extra/true_max_context_length': { value: 8192 } });
  expect(await short.test()).toMatchObject({ about: 'Set the context to 16,000 or more, now it is 8192' });
  await using pictures = await open({ 'GET /api/extra/version': { ...facts, llm: false } });
  await expect(pictures.test()).rejects.toThrow('no text model');
});
