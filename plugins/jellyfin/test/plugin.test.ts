import { expect, test } from 'vitest';
import { openServer, testServer } from '../../_emby/test/suite.ts';

testServer({
  plugin: 'jellyfin',
  version: '12.4.0',
  old: '10.8.13',
  reason: 'Video format not supported by the device',
  message: { body: { Header: 'Labstead', Text: 'Restart in a minute', TimeoutMs: 10_000 } },
});

test('refuses Emby', async () => {
  await using plugin = await openServer('jellyfin', { 'GET /System/Info/Public': { Version: '4.9.1', Id: 'a' } });
  await expect(plugin.test()).rejects.toThrow('There is no Jellyfin at this address');
});
