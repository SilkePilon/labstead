import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const ERRORS = 'GET /stats/errors';
const answers = await fixture(new URL('fixtures/v2027.json', import.meta.url));
const open = (more = {}, settings = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:8080' },
    settings,
  });
const error = (percentage: number, secondary = false) => ({ percentage, secondary, log_parameters: ['secret words'] });

test('shows recorded engines and the ones that fail', async () => {
  await using plugin = await open({}, { allowed: 1 });
  expect(await plugin.test()).toEqual({ version: '2027.1.1' });
  const { stat, issue } = await plugin.collect();
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['engines', 5],
    ['failing', 2],
  ]);
  expect(issue).toMatchObject([{ name: '2 search engines fail', why: 'duckduckgo, google cse', level: 'look' }]);
});

test('allows a few engines to fail', async () => {
  await using plugin = await open();
  expect((await plugin.collect()).issue).toEqual([]);
});

test('counts only engines that always fail', async () => {
  await using plugin = await open(
    {
      [ERRORS]: {
        a: [error(60), error(40)],
        b: [error(50)],
        c: [error(100, true)],
        ...Object.fromEntries(['d', 'e', 'f', 'g', 'h'].map((name) => [name, [error(100)]])),
      },
    },
    { allowed: 0 },
  );
  const { issue } = await plugin.collect();
  expect(issue).toMatchObject([{ count: 6, why: 'a, d, e, f and 2 more' }]);
  expect(JSON.stringify(issue)).not.toContain('secret');
});

test('works when the statistics are off', async () => {
  await using plugin = await open({ [ERRORS]: reply(404, 'Not found') }, { allowed: 0 });
  expect(await plugin.collect()).toMatchObject({ stat: [{ value: 5 }, { value: 0 }], issue: [] });
});

test('says what is wrong', async () => {
  await using plugin = await open({ 'GET /config': '<html></html>' });
  await expect(plugin.test()).rejects.toThrow('There is no SearXNG at this address');
  plugin.break(reply(429));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'limit' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
