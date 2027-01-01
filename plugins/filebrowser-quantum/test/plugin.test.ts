import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const SOURCES = 'GET /api/settings/sources';
const answers = await fixture(new URL('fixtures/v2.json', import.meta.url));
const open = (more = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:8080', token: 'test' },
  });
const source = (name: string, more = {}) => ({
  name,
  status: 'ready',
  numFiles: 10,
  used: 5e9,
  usedAlt: 1e12,
  total: 4e12,
  lastScanned: '2027-01-01T09:00:00Z',
  ...more,
});

test('shows recorded sources', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ about: '1 source' });
  const { stat, folder, issue } = await plugin.collect();
  expect(stat).toMatchObject([
    { id: 'files', value: 2 },
    { id: 'free', value: expect.any(Number) },
  ]);
  expect(folder).toMatchObject([{ name: 'srv', type: 'files', items: 2, scannedAt: expect.any(Number) }]);
  expect(issue).toEqual([]);
});

test('counts a disk with several sources once, and shows missing ones', async () => {
  await using plugin = await open({
    [SOURCES]: {
      Media: source('Media'),
      Work: source('Work', { numFiles: 5, status: 'indexing' }),
      Archive: source('Archive', { usedAlt: 1e12, total: 2e12 }),
      USB: source('USB', { status: 'unavailable', total: 0, usedAlt: 0, numFiles: 0 }),
    },
  });
  const { stat, folder, issue } = await plugin.collect();
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['files', 25],
    ['free', 4000],
  ]);
  expect(folder!.map(({ name }) => name)).toEqual(['Media', 'Work', 'Archive']);
  expect(issue).toMatchObject([{ id: 'lost-USB', name: 'USB is missing in FileBrowser' }]);
  expect((await plugin.collect()).issue![0]!.since).toBe(issue![0]!.since);
});

test('works without sources, and says what is wrong', async () => {
  await using plugin = await open({ [SOURCES]: {} });
  expect((await plugin.collect()).folder).toEqual([]);
  plugin.answer(SOURCES, reply(404));
  await expect(plugin.test()).rejects.toThrow('This version is too old, 2.0 or newer is needed');
  plugin.answer(SOURCES, '<html>');
  await expect(plugin.test()).rejects.toThrow('There is no FileBrowser Quantum at this address');
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
