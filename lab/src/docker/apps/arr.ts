import { call } from '../../http.ts';
import type { Secrets } from '../secrets.ts';
import { addressesOf, ready, type SetUp } from './context.ts';
import { readTitles, type Title } from './media-files.ts';

type Api = (path: string, json?: unknown, method?: string) => Promise<any>;

function apiOf(url: string, version: string, key: string): Api {
  return async (path, json, method) =>
    (await call(`${url}/api/${version}${path}`, { headers: { 'x-api-key': key }, json, method })).json;
}

async function createLogin(api: Api, password: string): Promise<void> {
  const host = await api('/config/host');
  await api(
    `/config/host/${host.id}`,
    {
      ...host,
      authenticationMethod: 'forms',
      authenticationRequired: 'enabled',
      username: 'alex',
      password,
      passwordConfirmation: password,
      analyticsEnabled: false,
    },
    'PUT',
  );
}

const filled = (schema: any, values: Record<string, unknown>) => ({
  ...schema,
  fields: schema.fields.map((field: any) => (field.name in values ? { ...field, value: values[field.name] } : field)),
});

async function connectQbittorrent(api: Api, secrets: Secrets, category: Record<string, string>): Promise<void> {
  if ((await api('/downloadclient')).length > 0) return;
  const schema = (await api('/downloadclient/schema')).find((item: any) => item.implementation === 'QBittorrent');
  const values = {
    host: 'qbittorrent',
    port: 8090,
    username: 'alex',
    password: secrets.QBITTORRENT_PASSWORD,
    ...category,
  };
  await api('/downloadclient', { ...filled(schema, values), name: 'qBittorrent', enable: true });
}

async function addTitles(
  api: Api,
  kind: 'movie' | 'series',
  root: string,
  titles: Title[],
  extra: object,
): Promise<void> {
  if ((await api('/rootfolder')).length === 0) await api('/rootfolder', { path: root });
  const profiles = await api('/qualityprofile');
  const profile = profiles.find((item: any) => item.name === 'Any') ?? profiles[0];
  const known = await api(`/${kind}`);
  for (const title of titles) {
    const results = await api(`/${kind}/lookup?term=${encodeURIComponent(title.title)}`);
    const match =
      results.find((item: any) => item.title.toLowerCase() === title.title.toLowerCase() && item.year === title.year) ??
      results.find((item: any) => item.year === title.year);
    if (!match) throw new Error(`No ${kind} found for ${title.title}`);
    if (known.some((item: any) => item.title === match.title)) continue;
    const folder = `${root}/${title.title.replaceAll(':', ' -')} (${title.year})`;
    await api(`/${kind}`, {
      ...match,
      id: 0,
      path: folder,
      rootFolderPath: root,
      qualityProfileId: profile.id,
      monitored: true,
      ...extra,
    });
  }
}

export const setUpRadarr: SetUp = async (secrets) => {
  const url = await ready(7878, '/ping');
  const api = apiOf(url, 'v3', secrets.RADARR_API_KEY);
  await createLogin(api, secrets.RADARR_PASSWORD);
  await connectQbittorrent(api, secrets, { movieCategory: 'radarr' });
  await addTitles(api, 'movie', '/media/movies', (await readTitles()).movies, {
    minimumAvailability: 'released',
    addOptions: { searchForMovie: false },
  });
  return { ...addressesOf(7878), username: 'alex', password: secrets.RADARR_PASSWORD, apiKey: secrets.RADARR_API_KEY };
};

export const setUpSonarr: SetUp = async (secrets) => {
  const url = await ready(8989, '/ping');
  const api = apiOf(url, 'v3', secrets.SONARR_API_KEY);
  await createLogin(api, secrets.SONARR_PASSWORD);
  await connectQbittorrent(api, secrets, { tvCategory: 'sonarr' });
  await addTitles(api, 'series', '/media/series', (await readTitles()).series, {
    seasonFolder: true,
    addOptions: { monitor: 'all', searchForMissingEpisodes: false },
  });
  return { ...addressesOf(8989), username: 'alex', password: secrets.SONARR_PASSWORD, apiKey: secrets.SONARR_API_KEY };
};

export const setUpProwlarr: SetUp = async (secrets) => {
  const url = await ready(9696, '/ping');
  const api = apiOf(url, 'v1', secrets.PROWLARR_API_KEY);
  await createLogin(api, secrets.PROWLARR_PASSWORD);
  const apps = await api('/applications');
  const schemas = await api('/applications/schema');
  for (const [name, port, key] of [
    ['Sonarr', 8989, secrets.SONARR_API_KEY],
    ['Radarr', 7878, secrets.RADARR_API_KEY],
  ]) {
    if (apps.some((app: any) => app.name === name)) continue;
    const schema = schemas.find((item: any) => item.implementation === name);
    const values = {
      prowlarrUrl: 'http://prowlarr:9696',
      baseUrl: `http://${String(name).toLowerCase()}:${port}`,
      apiKey: key,
    };
    await api('/applications?forceSave=true', { ...filled(schema, values), name, syncLevel: 'fullSync' });
  }
  if ((await api('/indexer')).length === 0) {
    const schema = (await api('/indexer/schema')).find((item: any) => item.definitionName === 'internetarchive');
    const profile = (await api('/appprofile'))[0];
    await api('/indexer?forceSave=true', {
      ...schema,
      name: 'Internet Archive',
      enable: true,
      appProfileId: profile.id,
      priority: 25,
    });
  }
  return {
    ...addressesOf(9696),
    username: 'alex',
    password: secrets.PROWLARR_PASSWORD,
    apiKey: secrets.PROWLARR_API_KEY,
  };
};
