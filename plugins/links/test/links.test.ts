import { expect, it } from 'vitest';
import { readRows } from '../plugin.ts';

it('makes an app of a link and an address of a link to a known app', () => {
  const { app, route } = readRows([
    { name: 'Router', address: 'http://192.0.2.1', logo: 'openwrt' },
    { name: 'Jellyfin', address: 'https://jellyfin.home.example/web', app: 'jellyfin' },
  ]);
  expect(app).toEqual([
    { id: '192-0-2-1', name: 'Router', link: 'http://192.0.2.1', logo: 'openwrt', state: 'running', origin: 'link' },
  ]);
  expect(route).toEqual([
    expect.objectContaining({ app: 'jellyfin', host: 'jellyfin.home.example', encrypted: true, reach: 'local' }),
  ]);
});
