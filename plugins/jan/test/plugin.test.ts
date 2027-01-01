import { type Answers, openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';

const open = (more: Answers = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { address: 'http://192.0.2.10:1337', key: 'test' },
    answers: { 'GET /v1/models': { object: 'list', data: [{ id: 'Jan-v3-4B' }, { id: 'big-70b' }] }, ...more },
  });

it('offers the models of Jan', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Jan', about: '2 models' });
  expect(await plugin.call('assistant.list')).toMatchObject([{ for: 'fast' }, { id: 'big-70b', for: 'chat' }]);
});
it('says what is wrong', async () => {
  await using locked = await open({ 'GET /v1/models': reply(401) });
  await expect(locked.test()).rejects.toMatchObject({ code: 'login' });
  await using empty = await open({ 'GET /v1/models': { data: [] } });
  await expect(empty.test()).rejects.toThrow('Jan has no model');
});
