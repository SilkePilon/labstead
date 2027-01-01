import { openPlugin } from '@labstead/kit/test';
import { expect, it } from 'vitest';

const model = (name: string, size: number, ...capabilities: string[]) => ({ name, size, capabilities });
const open = (models: object[], context = 16384) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { address: 'http://192.0.2.10:11434' },
    answers: {
      'GET /api/version': { version: '0.40.26' },
      'GET /api/tags': { models },
      'POST /api/show': { serving_context_length: context },
    },
  });
const all = [
  model('nomic-embed-text', 3e8, 'embedding'),
  model('tiny', 1e9, 'completion', 'tools'),
  model('qwen3.5:9b', 6.5e9, 'completion', 'tools', 'thinking'),
];

it('lists models that can use tools, the largest first', async () => {
  await using plugin = await open(all);
  expect(await plugin.test()).toEqual({ name: 'Ollama', version: '0.40.26', about: '2 models' });
  expect(await plugin.call('assistant.list')).toEqual([
    { id: 'qwen3.5:9b', name: 'qwen3.5:9b', for: 'chat' },
    { id: 'tiny', name: 'tiny', for: 'fast' },
  ]);
});
it('warns about a short context', async () => {
  await using plugin = await open(all, 4096);
  expect(await plugin.test()).toMatchObject({ about: 'Set OLLAMA_CONTEXT_LENGTH to 16384, now it is 4096' });
});
it('tells how to get a model', async () => {
  await using empty = await open([]);
  await expect(empty.test()).rejects.toThrow('ollama pull');
  await using wrong = await open(all.slice(0, 1));
  await expect(wrong.test()).rejects.toThrow('can use tools');
});
