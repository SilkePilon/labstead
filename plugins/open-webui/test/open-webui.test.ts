import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:3000', key: 'test' };
const answers = await fixture(new URL('fixtures/v0.14.json', import.meta.url));
const open = (more = {}) => openPlugin(folder, { answers: { ...answers, ...more }, fields });
const refused = reply(401, { detail: 'You do not have permission to access this resource.' });
const valuesOf = (stat: { id: string; value: number }[] = []) =>
  Object.fromEntries(stat.map(({ id, value }) => [id, value]));

it('shows state, version and numbers', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '0.14.3', about: '2 models' });
  const { app, stat } = await plugin.collect();
  expect(app).toMatchObject([{ state: 'running', version: '0.14.3', addresses: ['192.0.2.10:3000'] }]);
  expect(valuesOf(stat as never)).toEqual({ users: 3, models: 2, active: 3, waiting: 1 });
});

it('shows what the key of a normal user allows', async () => {
  await using plugin = await open({
    'GET /api/v1/users/?page=1': refused,
    'GET /api/v1/users/?page=1&role=pending': refused,
    'GET /api/usage': reply(403, { detail: 'Access denied' }),
  });
  expect(await plugin.test()).toMatchObject({ about: '2 models' });
  expect(valuesOf((await plugin.collect('numbers')).stat as never)).toEqual({ models: 2 });
});

it('works without models', async () => {
  await using plugin = await open({ 'GET /api/models': { data: [] } });
  expect(await plugin.test()).toMatchObject({ about: '0 models' });
  expect(valuesOf((await plugin.collect('numbers')).stat as never)).toMatchObject({ models: 0 });
});

it('says what is wrong', async () => {
  await using locked = await open({ 'GET /api/models': refused });
  await expect(locked.test()).rejects.toMatchObject({ code: 'login' });
  await using other = await open({ 'GET /api/models': '<html></html>' });
  await expect(other.test()).rejects.toThrow('There is no Open WebUI at this address');
  await using broken = await open({ 'GET /api/version': reply(500) });
  expect((await broken.collect('state')).app).toMatchObject([{ state: 'down' }]);
});

it('offers its models to the assistant and counts only those at home as free', async () => {
  const data = [
    { id: 'gpt-large', name: 'GPT Large', owned_by: 'openai', connection_type: 'external' },
    { id: 'qwen3.5:27b', owned_by: 'ollama', connection_type: 'local' },
    { id: 'arena-model', arena: true },
  ];
  await using plugin = await open({ 'GET /api/models': { data } });
  expect(await plugin.call('assistant.list')).toEqual([
    { id: 'qwen3.5:27b', name: 'qwen3.5:27b', for: 'chat', price: { input: 0, output: 0 } },
    { id: 'gpt-large', name: 'GPT Large', for: 'chat' },
  ]);
});
