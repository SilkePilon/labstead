import { reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { openClient, type Row } from '../../_downloads/test/suite.ts';

const fields = { address: 'http://192.0.2.10:5030', key: 'test' };
const LIST = 'GET /api/v0/transfers/downloads';
const directory = '@@music\\Brad Sucks\\Out of It';
const file = (id: string, state: string, more: Row = {}) => ({
  id,
  username: 'sam',
  direction: 'Download',
  filename: `${directory}\\${id}.flac`,
  size: 1000,
  state,
  requestedAt: '2027-01-01T05:00:00.0000000Z',
  bytesTransferred: 0,
  averageSpeed: 0,
  ...more,
});
const answers = (...files: Row[]) => ({
  'GET /api/v0/application': { version: { current: '0.26.2.0' }, server: { isLoggedIn: true } },
  [LIST]: [{ username: 'sam', directories: [{ directory, fileCount: files.length, files }] }],
});
const open = (...files: Row[]) => openClient('slskd', answers(...files), fields);
const ID = `sam|${directory}`;

test('shows a folder as one download', async () => {
  const done = file('1', 'Completed, Succeeded', { bytesTransferred: 1000 });
  await using plugin = await open(
    done,
    file('2', 'InProgress', { bytesTransferred: 500, averageSpeed: 100 }),
    file('3', 'Queued, Remotely'),
    file('4', 'Completed, Cancelled'),
  );
  expect(await plugin.test()).toEqual({ name: 'slskd', version: '0.26.2' });
  expect((await plugin.collect()).download).toMatchObject([
    {
      id: ID,
      name: 'Out of It',
      note: '3 files from sam',
      state: 'running',
      progress: 50,
      speed: 100,
      timeLeft: 15_000,
    },
  ]);
});

test.each([
  ['Completed, TimedOut', 'No answer in time'],
  ['Completed, Rejected', 'Refused by the other user'],
])('says why a download failed: %s', async (state, problem) => {
  await using plugin = await open(file('1', 'Completed, Succeeded', { bytesTransferred: 1000 }), file('2', state));
  expect((await plugin.collect()).download).toMatchObject([{ state: 'failed', problem }]);
});

test('retries the failed files and removes the folder', async () => {
  await using plugin = await open(file('1', 'Completed, Succeeded'), file('2', 'Completed, Errored'));
  plugin.answer('POST /api/v0/transfers/downloads/sam', '');
  plugin.answer('DELETE /api/v0/transfers/downloads/sam/1', reply(404));
  plugin.answer('DELETE /api/v0/transfers/downloads/sam/2', '');
  await plugin.collect();
  await plugin.act('retry', ID);
  await plugin.act('remove', ID, { files: false });
  expect(plugin.changes).toMatchObject([
    { method: 'POST', body: [{ filename: `${directory}\\2.flac`, size: 1000 }] },
    { method: 'DELETE', path: '/api/v0/transfers/downloads/sam/1', query: { remove: true } },
    { method: 'DELETE', path: '/api/v0/transfers/downloads/sam/2' },
  ]);
});

test('works without downloads, and says what is wrong', async () => {
  await using plugin = await openClient('slskd', { ...answers(), [LIST]: [] }, fields);
  expect((await plugin.collect()).download).toEqual([]);
  plugin.answer('GET /api/v0/application', { version: { current: '0.26.2.0' }, server: { isLoggedIn: false } });
  expect((await plugin.test()).about).toBe('Not signed in to Soulseek');
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break(reply(200, '<html>'));
  await expect(plugin.test()).rejects.toThrow('There is no slskd at this address');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
