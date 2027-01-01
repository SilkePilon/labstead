import { type Answers, openPlugin, reply, type Sent } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'https://stats.example.com/', sites: 'Example.com, https://blog.example.com/', key: 'test' };
const query = 'POST /api/v2/query';
const row = (metrics: number[], ...dimensions: string[]) => ({ metrics, dimensions });
const results = (...rows: object[]) => ({ results: rows, meta: {}, query: {} });
const answers: Answers = {
  [query]: ({ body }: Sent) => {
    const { site_id: name, dimensions: [dimension] = [] } = body as { site_id: string; dimensions?: string[] };
    if (name !== 'example.com') return dimension ? results() : results(row([0, 0]));
    if (dimension === 'visit:country') return results(row([5], 'NL'), row([2], 'DE'), row([1], ''));
    if (dimension === 'event:page') return results(row([9], '/'), row([5], '/posts'));
    return results(row([8, 14]));
  },
  'GET /api/v1/stats/realtime/visitors': ({ query: asked }: Sent) => (asked?.site_id === 'example.com' ? 3 : 0),
};
const open = (more: Answers = {}, other: object = {}) =>
  openPlugin(folder, { answers: { ...answers, ...more }, fields: { ...fields, ...other } });

test('shows the visitors of today and who is there now', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Plausible', about: '2 websites' });
  const { site } = await plugin.collect();
  expect(site).toMatchObject([
    {
      id: 'example.com',
      hosts: ['example.com'],
      link: 'https://stats.example.com/example.com',
      visitors: 8,
      views: 14,
      online: 3,
      countries: [
        { code: 'NL', visitors: 5 },
        { code: 'DE', visitors: 2 },
      ],
      pages: [{ path: '/', views: 9 }, { path: '/posts' }],
    },
    { id: 'blog.example.com', visitors: 0, views: 0, online: 0, countries: [], pages: [] },
  ]);
});

test('asks for today, and as little as possible', async () => {
  await using plugin = await open({}, { sites: 'example.com' });
  await plugin.collect('sites');
  expect(plugin.sent.map(({ body }) => body)).toEqual([
    { site_id: 'example.com', metrics: ['visitors', 'pageviews'], date_range: 'day' },
    {
      site_id: 'example.com',
      metrics: ['visitors'],
      dimensions: ['visit:country'],
      date_range: 'day',
      pagination: { limit: 50 },
    },
    {
      site_id: 'example.com',
      metrics: ['pageviews'],
      dimensions: ['event:page'],
      date_range: 'day',
      pagination: { limit: 10 },
    },
  ]);
});

test('says what is wrong', async () => {
  await using none = await open({}, { sites: ' , ' });
  await expect(none.test()).rejects.toThrow('at least one website');
  await using plugin = await open();
  plugin.break(reply(401, { error: 'Invalid API key or site ID.' }));
  await expect(plugin.test()).rejects.toThrow('may not see example.com');
  plugin.break(reply(404));
  await expect(plugin.test()).rejects.toThrow('older than 3.0');
  plugin.break(reply(200, '<html>'));
  await expect(plugin.test()).rejects.toThrow('There is no Plausible');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
