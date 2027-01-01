import { openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:1234' };
const models = [
  {
    type: 'llm',
    key: 'big',
    display_name: 'Big',
    size_bytes: 2e10,
    loaded_instances: [],
    capabilities: { trained_for_tool_use: true },
  },
  {
    type: 'llm',
    key: 'small',
    display_name: 'Small',
    size_bytes: 2e9,
    loaded_instances: [{ id: 'small' }],
    capabilities: { trained_for_tool_use: true },
  },
  { type: 'llm', key: 'plain', display_name: 'Plain', size_bytes: 1e9, capabilities: { trained_for_tool_use: false } },
  { type: 'embedding', key: 'vectors', size_bytes: 1e8 },
];

it('lists models that can use tools, loaded ones first', async () => {
  await using plugin = await openPlugin(folder, { fields, answers: { 'GET /api/v1/models': { models } } });
  expect(await plugin.test()).toEqual({ name: 'LM Studio', about: '2 models' });
  expect((await plugin.call('assistant.list')).map(({ name }: { name: string }) => name)).toEqual(['Small', 'Big']);
});
it('asks for a newer version when the list is missing', async () => {
  await using plugin = await openPlugin(folder, { fields, answers: { 'GET /api/v1/models': reply(404) } });
  await expect(plugin.test()).rejects.toThrow('0.4');
});
