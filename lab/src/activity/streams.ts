import { call } from '../http.ts';

type Account = { username: string; password: string };
type Viewer = { account: Account; client: string; device: string; paused: boolean; offset: number };

const ticks = 10_000_000;
const step = 10;

async function play(url: string, viewer: Viewer): Promise<never> {
  const identity = `MediaBrowser Client="${viewer.client}", Device="${viewer.device}", DeviceId="lab-${viewer.device.replaceAll(' ', '-')}", Version="1.0.0"`;
  const login = (
    await call(`${url}/Users/AuthenticateByName`, {
      headers: { authorization: identity },
      json: { Username: viewer.account.username, Pw: viewer.account.password },
    })
  ).json;
  const headers = { authorization: `${identity}, Token="${login.AccessToken}"` };
  const movies = (await call(`${url}/Items?recursive=true&includeItemTypes=Movie&sortBy=SortName`, { headers })).json
    .Items;
  for (let index = viewer.offset; ; index++) {
    const movie = movies[index % movies.length];
    const length = movie.RunTimeTicks / ticks;
    const report = (path: string, seconds: number) =>
      call(`${url}/Sessions/Playing${path}`, {
        headers,
        json: {
          ItemId: movie.Id,
          MediaSourceId: movie.Id,
          PositionTicks: Math.round(seconds * ticks),
          IsPaused: viewer.paused,
          CanSeek: true,
          PlayMethod: 'DirectPlay',
        },
      });
    await report('', 0);
    for (let seconds = viewer.paused ? length / 3 : 0; seconds < length; seconds += viewer.paused ? 0 : step) {
      await report('/Progress', seconds);
      await new Promise((done) => setTimeout(done, step * 1000));
    }
    await report('/Stopped', length);
  }
}

export function startStreams(jellyfin: any): Promise<never>[] {
  const viewers: Viewer[] = [
    { account: jellyfin.otherUser, client: 'Jellyfin Android TV', device: 'Living room', paused: false, offset: 0 },
    { account: jellyfin, client: 'Jellyfin iOS', device: 'Phone', paused: true, offset: 3 },
  ];
  return viewers.map((viewer) => play(jellyfin.networkUrl, viewer));
}
