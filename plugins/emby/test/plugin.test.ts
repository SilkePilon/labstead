import { expect, test } from 'vitest';
import { openServer, testServer } from '../../_emby/test/suite.ts';

testServer({
  plugin: 'emby',
  version: '4.10.3.0',
  old: '4.6.7.0',
  reason: 'File type not supported by the device',
  message: { query: { Header: 'Labstead', Text: 'Restart in a minute', TimeoutMs: 10_000 } },
});

test('refuses Jellyfin', async () => {
  const info = { Version: '12.4.0', Id: 'a', ProductName: 'Jellyfin Server' };
  await using plugin = await openServer('emby', { 'GET /System/Info/Public': info });
  await expect(plugin.test()).rejects.toThrow('There is no Emby at this address');
});
