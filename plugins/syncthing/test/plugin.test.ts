import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const answers = await fixture(new URL('fixtures/v2.json', import.meta.url));
const open = (more = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:8384', key: 'test' },
  });
const DISK = 'GET /rest/events/disk?since=0&timeout=1';
const DOCUMENTS = 'GET /rest/db/status?folder=documents';
const idle = { state: 'idle', globalBytes: 100, globalFiles: 2, needBytes: 0, needTotalItems: 0, pullErrors: 0 };
const nas = Object.keys((answers['GET /rest/stats/device'] ?? {}) as object).find((id) => id.startsWith('7HOM'))!;
const links = (more = {}) => ({
  connections: {
    [nas]: { connected: true, isLocal: false, address: '', type: 'tcp-client', clientVersion: '', ...more },
  },
});

test('shows recorded folders, devices and conflicts', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({
    name: 'Syncthing on sync-a',
    version: '2.2.0',
    same: expect.stringMatching(/^UVMNSLX/),
  });
  const { syncFolder, device, issue } = await plugin.collect();
  expect(syncFolder).toMatchObject([
    { id: 'documents', state: 'synced', size: 1_000_023, items: 8, left: 0, devices: 2, cannot: ['resume'] },
    { id: 'pictures', state: 'synced', size: 30_000_000 },
  ]);
  expect(device).toMatchObject([
    { name: 'nas', state: 'online', connection: 'direct', version: '2.2.0', shares: ['documents', 'pictures'] },
  ]);
  expect(issue).toMatchObject([{ id: 'conflict-documents', name: '2 conflicts in documents', count: 2 }]);
  expect(JSON.stringify(issue)).not.toContain('shared');
});

test.each([
  [
    { state: 'syncing', needBytes: 40, needTotalItems: 1 },
    { state: 'syncing', left: 40 },
  ],
  [
    { state: 'error', error: 'folder path missing', needTotalItems: 0 },
    { state: 'outOfSync', problem: 'Folder path missing' },
  ],
  [
    { pullErrors: 3, needTotalItems: 3 },
    { state: 'outOfSync', problem: '3 items cannot be synced' },
  ],
  [{ needTotalItems: 1 }, { state: 'outOfSync', problem: '1 item to sync' }],
  [{ state: 'scanning' }, { state: 'synced' }],
])('reads the state of %o', async (more, expected) => {
  await using plugin = await open({ [DOCUMENTS]: { ...idle, ...more }, 'GET /rest/system/connections': links() });
  const { syncFolder } = await plugin.collect('folders');
  expect(syncFolder![0]).toMatchObject(expected);
});

test('tells when no other device is online, and reads relays', async () => {
  await using plugin = await open({
    [DOCUMENTS]: { ...idle, needTotalItems: 2 },
    'GET /rest/system/connections': links({ connected: false }),
  });
  const { syncFolder } = await plugin.collect('folders');
  expect(syncFolder![0]).toMatchObject({ problem: 'No other device is online' });
  plugin.answer('GET /rest/system/connections', links({ type: 'relay-client', address: '198.51.100.1:443' }));
  const { device } = await plugin.collect('devices');
  expect(device![0]).toMatchObject({ connection: 'relayed' });
  expect(device![0]!.ips).toBeUndefined();
});

test('forgets conflicts that are solved', async () => {
  const event = (action: string) => ({
    data: {
      action,
      folder: 'documents',
      label: 'Documents',
      path: 'a.sync-conflict-20270101-090000-ABCDEFG.txt',
      type: 'file',
    },
  });
  await using plugin = await open({ [DISK]: [event('modified'), event('deleted')] });
  expect((await plugin.collect('conflicts')).issue).toEqual([]);
  plugin.answer(DISK, null);
  expect((await plugin.collect('conflicts')).issue).toEqual([]);
});

test('scans, pauses and resumes', async () => {
  await using plugin = await open({
    'POST /rest/db/scan?folder=documents': '',
    'PATCH /rest/config/folders/documents': '',
    [`PATCH /rest/config/devices/${nas}`]: '',
  });
  await plugin.collect();
  await plugin.act('sync', 'documents');
  await plugin.act('pause', 'syncFolder:documents');
  await plugin.act('resume', 'syncFolder:documents');
  await plugin.act('pause', `device:${nas}`);
  expect(plugin.changes.map(({ path, query, body }) => [path, query ?? body])).toEqual([
    ['/rest/db/scan', { folder: 'documents' }],
    ['/rest/config/folders/documents', { paused: true }],
    ['/rest/config/folders/documents', { paused: false }],
    [`/rest/config/devices/${nas}`, { paused: true }],
  ]);
});

test('shows a paused folder without asking for its status', async () => {
  await using plugin = await open({
    'GET /rest/config/folders': [{ id: 'music', label: '', type: 'sendreceive', paused: true, devices: [] }],
  });
  expect((await plugin.collect('folders')).syncFolder).toMatchObject([{ name: 'music', state: 'paused' }]);
  expect(plugin.sent.map(({ path }) => path)).not.toContain('/rest/db/status');
});

test('says what is wrong', async () => {
  await using plugin = await open();
  plugin.break(reply(403, 'CSRF Error'));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
