import { call } from '../../http.ts';
import { waitFor } from '../../wait.ts';
import { addressesOf, ready, type SetUp } from './context.ts';

const client = 'MediaBrowser Client="Lab", Device="Lab", DeviceId="lab", Version="1.0.0"';

export const setUpJellyfin: SetUp = async (secrets) => {
  const url = await ready(8096, '/health');
  const password = secrets.JELLYFIN_PASSWORD;
  const before = { authorization: client };
  const wizard = (await call(`${url}/System/Info/Public`)).json;
  if (!wizard.StartupWizardCompleted) {
    await call(`${url}/Startup/Configuration`, {
      headers: before,
      json: { ServerName: 'mini', UICulture: 'en-US', MetadataCountryCode: 'US', PreferredMetadataLanguage: 'en' },
    });
    await waitFor('Jellyfin first user', 30, async () => (await call(`${url}/Startup/User`, { headers: before })).json);
    await call(`${url}/Startup/User`, { headers: before, json: { Name: 'alex', Password: password } });
    await call(`${url}/Startup/Complete`, { method: 'POST', headers: before });
  }
  const login = (
    await call(`${url}/Users/AuthenticateByName`, { headers: before, json: { Username: 'alex', Pw: password } })
  ).json;
  const headers = { authorization: `${client}, Token="${login.AccessToken}"` };
  const folders = (await call(`${url}/Library/VirtualFolders`, { headers })).json;
  for (const [name, type, path] of [
    ['Movies', 'movies', '/media/movies'],
    ['Series', 'tvshows', '/media/series'],
  ]) {
    if (folders.some((folder: any) => folder.Name === name)) continue;
    const query = new URLSearchParams({ name, collectionType: type, paths: path, refreshLibrary: 'true' });
    await call(`${url}/Library/VirtualFolders?${query}`, { headers, json: { LibraryOptions: {} } });
  }
  const users = (await call(`${url}/Users`, { headers })).json;
  if (!users.some((user: any) => user.Name === 'sam')) {
    await call(`${url}/Users/New`, { headers, json: { Name: 'sam', Password: password } });
  }
  await call(`${url}/Auth/Keys?app=Labstead`, { method: 'POST', headers });
  const keys = (await call(`${url}/Auth/Keys`, { headers })).json.Items;
  const apiKey = keys.find((key: any) => key.AppName === 'Labstead').AccessToken;
  return { ...addressesOf(8096), username: 'alex', password, apiKey, otherUser: { username: 'sam', password } };
};
