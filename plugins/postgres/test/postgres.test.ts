import { openPlugin } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { failure, postgres, type Served } from './server.ts';

const folder = new URL('..', import.meta.url);
const fields = { address: '192.0.2.10', user: 'labstead', password: 'test' };
const activity = {
  version: '18.7 (Debian 18.7-1)',
  standby: 'f',
  started: '1798807664540',
  most: '100',
  connections: '12',
  slow: '1',
  blocked: '0',
  queries: '948',
  hits: '98.84',
  copies: '0',
  waiting: '0',
};
const rows = {
  'as standby': [activity],
  'as receiving': [{ lag: null, receiving: '0' }],
  datfrozenxid: [
    { name: 'photos', age: '900', size: '7856655' },
    { name: 'wiki', age: '900', size: null },
  ],
  pg_stat_user_tables: [{ at: null }],
  "'server_version') as version": [{ version: '18.7' }],
};
const open = (more: Partial<Served> = {}) => {
  const { server, asked } = postgres({ rows, ...more });
  return openPlugin(folder, { answers: { 'tcp 192.0.2.10:5432': server }, fields }).then((plugin) =>
    Object.assign(plugin, { asked }),
  );
};

test('signs in and shows the server with its databases', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '18.7' });
  const { database } = await plugin.collect();
  expect(database).toMatchObject([
    {
      id: 'server',
      engine: 'PostgreSQL',
      state: 'online',
      version: '18.7',
      connections: 12,
      maxConnections: 100,
      slow: 1,
      size: 7_856_655,
      databases: [{ name: 'photos', size: 7_856_655 }, { name: 'wiki' }],
    },
  ]);
  expect(database![0].role).toBeUndefined();
});

test.each([{ md5: true }, { plain: true }])('signs in the older way %o', async (way) => {
  await using plugin = await open(way);
  expect(await plugin.test()).toEqual({ version: '18.7' });
});

test.each([
  [{ standby: 't' }, { lag: '400000', receiving: '1' }, { role: 'copy', state: 'online', lag: 400_000 }],
  [{ standby: 't' }, { lag: '5', receiving: '0' }, { state: 'degraded', problem: 'Replication has stopped' }],
  [{ copies: '2' }, { lag: '29', receiving: '0' }, { role: 'main', copies: 2, state: 'online', lag: 29 }],
])('tells how replication goes %#', async (more, copy, expected) => {
  await using plugin = await open({
    rows: { ...rows, 'as standby': [{ ...activity, ...more }], 'as receiving': [copy] },
  });
  expect((await plugin.collect('now')).database).toMatchObject([expected]);
});

test('says that vacuum is overdue', async () => {
  const old = [{ name: 'photos', age: '1900000000', size: '1' }];
  await using plugin = await open({ rows: { ...rows, datfrozenxid: old } });
  expect((await plugin.collect()).database).toMatchObject([
    { state: 'degraded', problem: 'Vacuum is overdue in photos' },
  ]);
});

test.each([
  ['28P01', 'password authentication failed for user "x"', 'login', 'The user or password is wrong'],
  ['3D000', 'database "nope" does not exist', 'input', 'There is no database'],
  ['53300', 'sorry, too many clients already', 'limit', 'too many clients'],
])('explains refusal %s', async (code, text, expected, message) => {
  await using plugin = await open({ refuses: failure(code, text) });
  await expect(plugin.test()).rejects.toMatchObject({ code: expected, message: expect.stringContaining(message) });
});

test('shows a server that does not answer as offline', async () => {
  await using plugin = await open();
  plugin.break('refused');
  expect((await plugin.collect('now')).database).toMatchObject([{ state: 'offline' }]);
});

test('never reads from tables of people', async () => {
  await using plugin = await open();
  await plugin.collect();
  const sources = plugin.asked.flatMap((text) =>
    [...text.matchAll(/\bfrom\s+([a-z_]+)\b(?! *\(|\(| - )/g)].map(([, name]) => name),
  );
  expect(sources.length).toBeGreaterThan(5);
  expect(sources.filter((name) => !name!.startsWith('pg_'))).toEqual([]);
});
