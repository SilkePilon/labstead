import { type Answers, openPlugin, reply, type Sent } from '@labstead/kit/test';
import { describe, expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:3000', user: 'viewer', password: 'test' };
const list = (data: object[], count = data.length, page = 1) => ({ data, count, page, pageSize: 100 });
const pages = [
  { x: '/', y: 9 },
  { x: '/posts', y: 5 },
];
const countries = [
  { x: 'NL', y: 5 },
  { x: null, y: 1 },
  { x: 'DE', y: 2 },
];
const metrics =
  (word: string) =>
  ({ query }: Sent) => {
    if (query?.type === 'country') return countries;
    return query?.type === word ? pages : reply(400, { error: { code: 'bad-request', status: 400 } });
  };
const usual: Answers = {
  'POST /api/auth/login': { token: 'abc', user: {} },
  'GET /api/websites': list([{ id: 'blog', name: 'Blog', domain: 'https://Blog.example.com/news' }]),
  'GET /api/websites/blog/stats': { pageviews: 14, visitors: 7, visits: 7, comparison: { visitors: 0 } },
  'GET /api/websites/blog/metrics': metrics('path'),
  'GET /api/websites/blog/active': { visitors: 3 },
};
const open = (more: Answers = {}) => openPlugin(folder, { answers: { ...usual, ...more }, fields });

describe.each([
  ['3', {}],
  [
    '2',
    {
      'GET /api/websites/blog/stats': { pageviews: { value: 14, prev: 2 }, visitors: { value: 7, prev: 1 } },
      'GET /api/websites/blog/metrics': metrics('url'),
    },
  ],
])('version %s', (_, more) => {
  test('shows the visitors of today', async () => {
    await using plugin = await open(more);
    expect(await plugin.test()).toEqual({ name: 'Umami', about: '1 website' });
    const { site } = await plugin.collect('sites');
    expect(site).toMatchObject([
      {
        id: 'blog',
        hosts: ['blog.example.com'],
        link: 'http://192.0.2.10:3000/websites/blog',
        visitors: 7,
        views: 14,
        countries: [
          { code: 'NL', visitors: 5 },
          { code: 'DE', visitors: 2 },
        ],
        pages: [{ path: '/', views: 9 }, { path: '/posts' }],
      },
    ]);
    const asked = plugin.sent.find(({ path }) => path?.endsWith('/stats'))!.query as Record<string, number>;
    expect(new Date(asked.startAt!).toISOString()).toMatch(/T00:00:00\.000Z$/);
    expect(asked.endAt).toBeGreaterThan(asked.startAt!);
  });
});

test('asks several websites of version 2 at the same time', async () => {
  const two = ['a', 'b'].map((id) => ({ id, name: id, domain: `${id}.example.com` }));
  const answers = ['a', 'b'].map((id) => [
    [`GET /api/websites/${id}/stats`, { pageviews: { value: 1 }, visitors: { value: 1 } }],
    [`GET /api/websites/${id}/metrics`, metrics('url')],
  ]);
  await using plugin = await open({ 'GET /api/websites': list(two), ...Object.fromEntries(answers.flat()) });
  expect((await plugin.collect('sites')).site).toMatchObject([{ pages: [{}, {}] }, { pages: [{}, {}] }]);
});

test.each([[{ visitors: 3 }], [{ x: 3 }]])('shows who is there now from %j', async (answer) => {
  await using plugin = await open({ 'GET /api/websites/blog/active': answer });
  expect((await plugin.collect()).site).toMatchObject([{ id: 'blog', online: 3, visitors: 7 }]);
});

test('reads several pages of websites, and works without any', async () => {
  const many = Array.from({ length: 120 }, (_, index) => ({ id: `w${index}`, name: `Site ${index}`, domain: null }));
  await using plugin = await open({
    'GET /api/websites': ({ query }: Sent) =>
      query?.page === 1 ? list(many.slice(0, 100), 120) : list(many.slice(100), 120, 2),
  });
  expect(await plugin.test()).toMatchObject({ about: '120 websites' });
  await using empty = await open({ 'GET /api/websites': list([]) });
  expect((await empty.collect()).site).toEqual([]);
});

test('signs in, and says what is wrong', async () => {
  await using plugin = await open();
  expect(await plugin.call('connect.session')).toMatchObject({ headers: { Authorization: expect.any(String) } });
  expect(plugin.sent.at(-1)?.body).toMatchObject({ username: 'viewer' });
  const session = async (answer: unknown) => {
    await using one = await open({ 'POST /api/auth/login': answer });
    await one.call('connect.session');
  };
  await expect(session(reply(401, { error: { code: 'incorrect-username-password' } }))).rejects.toThrow(
    'password is wrong',
  );
  await expect(session({ requiresTwoFactor: true, partialToken: 'x' })).rejects.toThrow('two factors');
  await expect(session('<html>')).rejects.toThrow('There is no Umami');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
