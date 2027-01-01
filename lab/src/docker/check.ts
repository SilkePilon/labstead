import { type Check, runChecks } from '../check.ts';
import { call } from '../http.ts';
import { attempt } from '../shell.ts';
import { readState } from '../state.ts';
import { localUrl } from './host.ts';

const api = async (path: string) => (await call(`${localUrl(2375)}${path}`)).json;

async function newestDigest(image: string, tag: string): Promise<string | null> {
  const { token } = (await call(`https://ghcr.io/token?scope=repository:${image}:pull`)).json;
  const headers = {
    authorization: `Bearer ${token}`,
    accept: 'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json',
  };
  return (await call(`https://ghcr.io/v2/${image}/manifests/${tag}`, { method: 'HEAD', headers })).headers.get(
    'docker-content-digest',
  );
}

async function memoryShare(name: string): Promise<number> {
  const { memory_stats: memory } = await api(`/containers/${name}/stats?stream=false`);
  return Math.round((100 * (memory.usage - (memory.stats.inactive_file ?? 0))) / memory.limit);
}

export async function checkDocker(): Promise<string[]> {
  const { docker } = await readState();
  if (!docker?.apps) return ['FAIL  the docker part was never started'];
  const { apps } = docker;
  const containers: any[] = await api('/containers/json?all=true');
  const one = (name: string) => containers.find((item) => item.Names.includes(`/${name}`));
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
  const checks: Check[] = [
    [
      'API on the socket',
      async () =>
        (
          await attempt('docker', ['-H', `unix://${docker.api.socket}`, 'version', '-f', '{{.Server.Version}}'])
        ).stdout.trim(),
    ],
    ['containers', async () => containers.length],
    ['cloudflared keeps restarting', async () => (await api('/containers/cloudflared/json')).RestartCount],
    ['linkding is unhealthy', async () => one('linkding').Status.includes('unhealthy')],
    ['filebrowser is stopped', async () => one('filebrowser').State === 'exited'],
    ['it-tools has no compose project', async () => !one('it-tools').Labels['com.docker.compose.project']],
    [
      'telegraf logs errors',
      async () => (await call(`${localUrl(2375)}/containers/telegraf/logs?stderr=true&tail=20`)).text.includes('E!'),
    ],
    [
      'links-cache is near its memory limit',
      async () => {
        const share = await memoryShare('links-cache');
        return share > 85 && share < 99 && `${share}%`;
      },
    ],
    ['memos has no compose file', async () => one('memos').Labels['com.docker.compose.project.config_files']],
    [
      'radarr:latest is older than the registry',
      async () => {
        const image = await api('/images/lscr.io/linuxserver/radarr:latest/json');
        const newest = await newestDigest('linuxserver/radarr', 'latest');
        return Boolean(newest) && !image.RepoDigests.some((digest: string) => digest.endsWith(newest!));
      },
    ],
    [
      'unused images',
      async () => {
        const used = new Set(containers.map((item) => item.ImageID));
        return (await api('/images/json')).filter((image: any) => !used.has(image.Id)).length;
      },
    ],
    [
      'unused volumes',
      async () => (await api('/volumes?filters=%7B%22dangling%22%3A%5B%22true%22%5D%7D')).Volumes.length,
    ],
    [
      'Jellyfin movies',
      async () =>
        (
          await call(`${apps.jellyfin.url}/Items?recursive=true&includeItemTypes=Movie`, {
            headers: { authorization: `MediaBrowser Token="${apps.jellyfin.apiKey}"` },
          })
        ).json.TotalRecordCount,
    ],
    [
      'Jellyfin streams',
      async () =>
        (
          await call(`${apps.jellyfin.url}/Sessions`, {
            headers: { authorization: `MediaBrowser Token="${apps.jellyfin.apiKey}"` },
          })
        ).json
          .filter((session: any) => session.NowPlayingItem)
          .map((session: any) => `${session.NowPlayingItem.Name} on ${session.DeviceName}`)
          .join(', '),
    ],
    [
      'Sonarr series',
      async () =>
        (await call(`${apps.sonarr.url}/api/v3/series`, { headers: { 'x-api-key': apps.sonarr.apiKey } })).json.length,
    ],
    [
      'Radarr movies',
      async () =>
        (await call(`${apps.radarr.url}/api/v3/movie`, { headers: { 'x-api-key': apps.radarr.apiKey } })).json.length,
    ],
    [
      'Radarr queue',
      async () =>
        (await call(`${apps.radarr.url}/api/v3/queue`, { headers: { 'x-api-key': apps.radarr.apiKey } })).json
          .totalRecords,
    ],
    [
      'Prowlarr indexers',
      async () =>
        (await call(`${apps.prowlarr.url}/api/v1/indexer`, { headers: { 'x-api-key': apps.prowlarr.apiKey } })).json
          .length,
    ],
    [
      'Seerr requests',
      async () =>
        (await call(`${apps.seerr.url}/api/v1/request`, { headers: { 'x-api-key': apps.seerr.apiKey } })).json.results
          .length,
    ],
    [
      'qBittorrent torrents',
      async () => {
        const login = await call(`${apps.qbittorrent.url}/api/v2/auth/login`, {
          headers: { referer: apps.qbittorrent.url },
          form: { username: 'alex', password: apps.qbittorrent.password },
        });
        const cookie = login.headers
          .getSetCookie()
          .map((value) => value.split(';')[0])
          .join('; ');
        return (await call(`${apps.qbittorrent.url}/api/v2/torrents/info`, { headers: { cookie } })).json
          .map((item: any) => `${item.state} ${Math.round(item.progress * 100)}%`)
          .join(', ');
      },
    ],
    [
      'Pi-hole',
      async () => {
        const { sid } = (await call(`${apps.pihole.url}/api/auth`, { json: { password: apps.pihole.password } })).json
          .session;
        const { queries } = (await call(`${apps.pihole.url}/api/stats/summary`, { headers: { 'x-ftl-sid': sid } }))
          .json;
        await call(`${apps.pihole.url}/api/auth`, { method: 'DELETE', headers: { 'x-ftl-sid': sid } });
        return `${queries.total} queries`;
      },
    ],
    [
      'AdGuard Home',
      async () =>
        `${
          (
            await call(`${apps.adguard.url}/control/stats`, {
              headers: { authorization: `Basic ${Buffer.from(`alex:${apps.adguard.password}`).toString('base64')}` },
            })
          ).json.num_dns_queries
        } queries`,
    ],
    [
      'Uptime Kuma metrics',
      async () =>
        (
          await call(`${apps['uptime-kuma'].url}/metrics`, {
            headers: { authorization: `Basic ${Buffer.from(`:${apps['uptime-kuma'].apiKey}`).toString('base64')}` },
          })
        ).text.match(/^monitor_status\{.*$/gm)?.length,
    ],
    [
      'Grafana dashboards',
      async () =>
        (await call(`${apps.grafana.url}/api/search?type=dash-db`, { headers: bearer(apps.grafana.token) })).json
          .length,
    ],
    [
      'Prometheus alerts',
      async () =>
        (await call(`${apps.prometheus.url}/api/v1/alerts`)).json.data.alerts
          .map((alert: any) => alert.labels.alertname)
          .join(', '),
    ],
    [
      'Home Assistant entities',
      async () =>
        (await call(`${apps.homeassistant.url}/api/states`, { headers: bearer(apps.homeassistant.token) })).json.length,
    ],
    [
      'Portainer endpoints',
      async () =>
        (await call(`${apps.portainer.url}/api/endpoints`, { headers: { 'x-api-key': apps.portainer.apiKey } })).json
          .length,
    ],
    [
      'ntfy messages',
      async () =>
        (await call(`${apps.ntfy.url}/home/json?poll=1`, { headers: bearer(apps.ntfy.token) })).text.trim().split('\n')
          .length,
    ],
    [
      'linkding bookmarks',
      async () =>
        (
          await call(`${apps.linkding.url}/api/bookmarks/`, {
            headers: { authorization: `Token ${apps.linkding.token}` },
          })
        ).json.count,
    ],
    [
      'Traefik routers',
      async () =>
        (await call(`${apps.traefik.url}/api/http/routers`)).json.filter((router: any) => router.provider === 'docker')
          .length,
    ],
    [
      'Watchtower metrics',
      async () =>
        (await call(`${apps.watchtower.url}/v1/metrics`, { headers: bearer(apps.watchtower.token) })).status === 200,
    ],
  ];
  if (apps.paperless)
    checks.push([
      'Paperless documents',
      async () =>
        (
          await call(`${apps.paperless.url}/api/documents/`, {
            headers: { authorization: `Token ${apps.paperless.token}` },
          })
        ).json.count,
    ]);
  if (apps.nextcloud)
    checks.push([
      'Nextcloud',
      async () =>
        (
          await call(`${apps.nextcloud.url}/ocs/v2.php/cloud/user?format=json`, {
            headers: {
              'ocs-apirequest': 'true',
              authorization: `Basic ${Buffer.from(`alex:${apps.nextcloud.appPassword}`).toString('base64')}`,
            },
          })
        ).json.ocs.data.id,
    ]);
  return runChecks(checks);
}
