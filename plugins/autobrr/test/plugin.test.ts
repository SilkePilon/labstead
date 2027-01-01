import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const answers = await fixture(new URL('fixtures/autobrr.json', import.meta.url));
const fields = { address: 'http://192.0.2.10:7474', key: 'test' };
const open = (more = {}) => openPlugin(folder, { answers: { ...answers, ...more }, fields });

test('shows filters, a broken network and added releases', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'autobrr', version: '1.94.0', cannot: [] });
  const { workflow, issue, stat, event } = await plugin.collect();
  expect(workflow!.map(({ name }) => name).sort()).toEqual(['Music', 'Open films']);
  expect(issue).toMatchObject([{ id: 'irc-1', name: 'autobrr: Example is not connected', level: 'look' }]);
  expect(stat).toMatchObject([{ value: 1 }, { value: 2 }, { value: 1 }]);
  expect(event).toMatchObject([{ reason: 'Added by the filter Open films' }]);
});

test('names the channel that is missing', async () => {
  const network = { id: 4, name: 'Net', enabled: true, healthy: false, connected: true, connection_errors: null };
  const channels = [
    { name: '#a', enabled: true, monitoring: true },
    { name: '#b', enabled: true, monitoring: false },
  ];
  await using plugin = await open({
    'GET /api/irc': [
      { ...network, channels },
      { ...network, id: 5, healthy: true },
      { ...network, id: 6, enabled: false },
    ],
  });
  const { issue } = await plugin.collect('networks');
  expect(issue).toMatchObject([{ id: 'irc-4', name: 'autobrr: Net is not working', why: 'Not in #b' }]);
});

test('switches filters and connects a network again', async () => {
  await using plugin = await open({ 'PUT /api/filters/1/enabled': '', 'POST /api/irc/network/1/restart': '' });
  await plugin.collect('filters', 'networks');
  await plugin.act('disable', '1');
  await plugin.act('enable', '1');
  await plugin.act('reconnect', 'irc-1');
  expect(plugin.changes).toMatchObject([
    { path: '/api/filters/1/enabled', body: { enabled: false } },
    { path: '/api/filters/1/enabled', body: { enabled: true } },
    { path: '/api/irc/network/1/restart' },
  ]);
});

test('works with a key that may do less', async () => {
  await using plugin = await open({ 'GET /api/irc': reply(403), 'GET /api/config': reply(403) });
  expect(await plugin.test()).toMatchObject({ name: 'autobrr', cannot: ['reconnect'] });
  expect((await plugin.collect()).issue).toEqual([]);
});

test('works without filters, and says what is wrong', async () => {
  await using plugin = await open({
    'GET /api/filters': null,
    'GET /api/irc': null,
    'GET /api/release': { data: null },
  });
  expect(await plugin.collect()).toMatchObject({ workflow: [], issue: [], event: [] });
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break(reply(200, '<html>'));
  await expect(plugin.test()).rejects.toThrow('There is no autobrr at this address');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
