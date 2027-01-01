import { call } from '../../http.ts';
import { addressesOf, ready, type SetUp } from './context.ts';

export const setUpSeerr: SetUp = async (secrets) => {
  const url = await ready(5055, '/api/v1/status');
  const password = secrets.JELLYFIN_PASSWORD;
  const api = `${url}/api/v1`;
  const initialized = (await call(`${api}/settings/public`)).json.initialized;
  const server = initialized
    ? {}
    : { hostname: 'jellyfin', port: 8096, useSsl: false, urlBase: '', serverType: 2, email: 'alex@example.com' };
  const login = await call(`${api}/auth/jellyfin`, { json: { username: 'alex', password, ...server } });
  const headers: Record<string, string> = {
    cookie: login.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; '),
  };
  const get = async (path: string) => (await call(`${api}${path}`, { headers })).json;
  const post = async (path: string, json?: unknown) =>
    (await call(`${api}${path}`, { headers, json, method: 'POST' })).json;
  if (!initialized) {
    await post('/settings/jellyfin/library/sync');
    for (const library of await get('/settings/jellyfin/library')) {
      await call(`${api}/settings/jellyfin/library/${library.id}`, { headers, method: 'PUT', json: { enabled: true } });
    }
    for (const [app, port, apiKey, folder] of [
      ['radarr', 7878, secrets.RADARR_API_KEY, '/media/movies'],
      ['sonarr', 8989, secrets.SONARR_API_KEY, '/media/series'],
    ] as const) {
      const found = await post(`/settings/${app}/test`, { hostname: app, port, apiKey, useSsl: false, baseUrl: '' });
      await post(`/settings/${app}`, {
        name: app === 'radarr' ? 'Radarr' : 'Sonarr',
        hostname: app,
        port,
        apiKey,
        useSsl: false,
        baseUrl: '',
        activeProfileId: found.profiles[0].id,
        activeProfileName: found.profiles[0].name,
        activeDirectory: folder,
        is4k: false,
        isDefault: true,
        syncEnabled: false,
        preventSearch: true,
        tags: [],
        tagRequests: false,
        overrideRule: [],
        ...(app === 'radarr'
          ? { minimumAvailability: 'released' }
          : {
              enableSeasonFolders: true,
              animeTags: [],
              seriesType: 'standard',
              animeSeriesType: 'anime',
              monitorNewItems: 'all',
            }),
      });
    }
    await post('/settings/initialize');
  }
  const apiKey = (await get('/settings/main')).apiKey;
  const people = await get('/settings/jellyfin/users');
  const sam = people.find((person: any) => person.username === 'sam');
  const users = (await get('/user')).results;
  if (!users.some((user: any) => user.jellyfinUsername === 'sam'))
    await post('/user/import-from-jellyfin', { jellyfinUserIds: [sam.id] });
  const samId = (await get('/user')).results.find((user: any) => user.jellyfinUsername === 'sam').id;
  if ((await get('/request')).results.length === 0) {
    for (const title of ['Wing It', 'Glass Half']) {
      const found = (await get(`/search?query=${encodeURIComponent(title)}`)).results.find(
        (item: any) => item.mediaType === 'movie',
      );
      if (found)
        await call(`${api}/request`, {
          headers: { 'x-api-key': apiKey, 'x-api-user': String(samId) },
          json: { mediaType: 'movie', mediaId: found.id },
        });
    }
  }
  return { ...addressesOf(5055), username: 'alex', password, apiKey, signIn: 'with the Jellyfin account' };
};
