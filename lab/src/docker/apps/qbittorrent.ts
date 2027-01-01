import { call } from '../../http.ts';
import { inside, networkUrl } from '../host.ts';
import { addressesOf, ready, type SetUp } from './context.ts';
import { emptyFileTorrent } from './torrent.ts';

const megabyte = 1024 * 1024;

const torrents = [
  { name: 'Sintel.2010.2160p.WEB-DL.x265-LAB.mkv', size: 3072 * megabyte, category: 'radarr', state: 'downloading' },
  { name: 'Charge.2022.1080p.WEB-DL.x264-LAB.mkv', size: 1400 * megabyte, category: 'radarr', state: 'stalled' },
  { name: 'Pioneer.One.S01E05.720p.WEB-DL.x264-LAB.mkv', size: 700 * megabyte, category: 'sonarr', state: 'stopped' },
  { name: 'open-maps-europe.tar', size: 900 * megabyte, category: 'other', state: 'seeding' },
];

export const setUpQbittorrent: SetUp = async (secrets) => {
  const url = await ready(8090, '/');
  const password = secrets.QBITTORRENT_PASSWORD;
  const login = await call(`${url}/api/v2/auth/login`, {
    headers: { referer: url },
    form: { username: 'alex', password },
  });
  const cookie = login.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');
  const headers = { referer: url, cookie };
  const known = (await call(`${url}/api/v2/torrents/info`, { headers })).json;
  for (const torrent of torrents) {
    if (known.some((item: any) => item.name === torrent.name)) continue;
    const served = torrent.state === 'downloading';
    if (served)
      await inside(['truncate', '-s', String(torrent.size), `/opt/appdata/homeassistant/www/${torrent.name}`]);
    if (torrent.state === 'seeding') {
      await inside(['truncate', '-s', String(torrent.size), `/srv/media/downloads/${torrent.name}`]);
      await inside(['chown', '1000:1000', `/srv/media/downloads/${torrent.name}`]);
    }
    const file = emptyFileTorrent(
      torrent.name,
      torrent.size,
      served ? `${networkUrl(8123)}/local/${torrent.name}` : undefined,
    );
    const body = new FormData();
    body.set('torrents', new Blob([new Uint8Array(file)]), `${torrent.name}.torrent`);
    body.set('category', torrent.category);
    body.set('savepath', '/media/downloads');
    body.set('dlLimit', String(150 * 1024));
    body.set('stopped', String(torrent.state === 'stopped'));
    await call(`${url}/api/v2/torrents/add`, { headers, method: 'POST', body });
  }
  return { ...addressesOf(8090), username: 'alex', password };
};
