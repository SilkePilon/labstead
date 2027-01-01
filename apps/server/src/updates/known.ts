const github = (rows: string) =>
  rows
    .trim()
    .split('\n')
    .map((row) => row.trim().split(/\s+/) as [image: string, repo: string]);

const repos = new Map(
  github(`
    jellyfin/jellyfin                 jellyfin/jellyfin
    linuxserver/jellyfin              jellyfin/jellyfin
    linuxserver/sonarr                Sonarr/Sonarr
    linuxserver/radarr                Radarr/Radarr
    linuxserver/prowlarr              Prowlarr/Prowlarr
    linuxserver/lidarr                Lidarr/Lidarr
    linuxserver/bazarr                morpheus65535/bazarr
    linuxserver/sabnzbd               sabnzbd/sabnzbd
    linuxserver/transmission          transmission/transmission
    linuxserver/calibre-web           janeczku/calibre-web
    linuxserver/heimdall              linuxserver/Heimdall
    linuxserver/nextcloud             nextcloud/server
    linuxserver/duplicati             duplicati/duplicati
    linuxserver/tautulli              Tautulli/Tautulli
    linuxserver/syncthing             syncthing/syncthing
    linuxserver/freshrss              FreshRSS/FreshRSS
    linuxserver/code-server           coder/code-server
    linuxserver/overseerr             sct/overseerr
    linuxserver/mariadb               MariaDB/server
    hotio/sonarr                      Sonarr/Sonarr
    hotio/radarr                      Radarr/Radarr
    hotio/prowlarr                    Prowlarr/Prowlarr
    hotio/lidarr                      Lidarr/Lidarr
    hotio/bazarr                      morpheus65535/bazarr
    hotio/sabnzbd                     sabnzbd/sabnzbd
    emby/embyserver                   MediaBrowser/Emby.Releases
    sctx/overseerr                    sct/overseerr
    fallenbagel/jellyseerr            seerr-team/seerr
    homeassistant/home-assistant      home-assistant/core
    koenkk/zigbee2mqtt                Koenkk/zigbee2mqtt
    nodered/node-red                  node-red/node-red
    photoprism/photoprism             photoprism/photoprism
    library/nextcloud                 nextcloud/server
    library/redis                     redis/redis
    valkey/valkey                     valkey-io/valkey
    library/elasticsearch             elastic/elasticsearch
    library/influxdb                  influxdata/influxdb
    library/telegraf                  influxdata/telegraf
    vaultwarden/server                dani-garcia/vaultwarden
    pihole/pihole                     pi-hole/docker-pi-hole
    adguard/adguardhome               AdguardTeam/AdGuardHome
    library/traefik                   traefik/traefik
    library/caddy                     caddyserver/caddy
    library/nginx                     nginx/nginx
    jc21/nginx-proxy-manager          NginxProxyManager/nginx-proxy-manager
    lucaslorentz/caddy-docker-proxy   lucaslorentz/caddy-docker-proxy
    cloudflare/cloudflared            cloudflare/cloudflared
    tailscale/tailscale               tailscale/tailscale
    qmcgaw/gluetun                    qdm12/gluetun
    portainer/portainer-ce            portainer/portainer
    portainer/portainer-ee            portainer/portainer
    portainer/agent                   portainer/portainer
    louislam/uptime-kuma              louislam/uptime-kuma
    louislam/dockge                   louislam/dockge
    glanceapp/glance                  glanceapp/glance
    b4bz/homer                        bastienwirtz/homer
    containrrr/watchtower             containrrr/watchtower
    crazymax/diun                     crazy-max/diun
    amir20/dozzle                     amir20/dozzle
    henrygd/beszel                    henrygd/beszel
    henrygd/beszel-agent              henrygd/beszel
    grafana/grafana                   grafana/grafana
    grafana/grafana-oss               grafana/grafana
    grafana/loki                      grafana/loki
    prom/prometheus                   prometheus/prometheus
    prom/node-exporter                prometheus/node_exporter
    prom/alertmanager                 prometheus/alertmanager
    cadvisor/cadvisor                 google/cadvisor
    victoriametrics/victoria-metrics  VictoriaMetrics/VictoriaMetrics
    netdata/netdata                   netdata/netdata
    gotenberg/gotenberg               gotenberg/gotenberg
    stirlingtools/stirling-pdf        Stirling-Tools/Stirling-PDF
    vabene1111/recipes                TandoorRecipes/recipes
    freshrss/freshrss                 FreshRSS/FreshRSS
    miniflux/miniflux                 miniflux/v2
    wallabag/wallabag                 wallabag/wallabag
    syncthing/syncthing               syncthing/syncthing
    filebrowser/filebrowser           filebrowser/filebrowser
    gitea/gitea                       go-gitea/gitea
    n8nio/n8n                         n8n-io/n8n
    ollama/ollama                     ollama/ollama
    authelia/authelia                 authelia/authelia
    lldap/lldap                       lldap/lldap
    binwiederhier/ntfy                binwiederhier/ntfy
    gotify/server                     gotify/server
    deluan/navidrome                  navidrome/navidrome
    corentinth/it-tools               CorentinTh/it-tools
    vikunja/vikunja                   go-vikunja/vikunja
    actualbudget/actual-server        actualbudget/actual
    duplicati/duplicati               duplicati/duplicati
    kopia/kopia                       kopia/kopia
    library/ghost                     TryGhost/Ghost
    metrics-server/metrics-server     kubernetes-sigs/metrics-server
    rancher/k3s                       k3s-io/k3s
    jenkins/jenkins                   jenkinsci/jenkins
    temporalio/auto-setup             temporalio/temporal
    minio/minio                       minio/minio
  `),
);

export const knownRepo = (path: string) => {
  const repo = repos.get(path);
  return repo && `https://github.com/${repo}`;
};
export const knownRepos = () => [...repos];

export interface KnownRule {
  oneway?: 'every' | 'minor' | 'major';
  steps?: 'major' | 'minor';
  last?: boolean;
  stay?: boolean;
  docs: string;
}
const rules: [paths: string, rule: KnownRule][] = [
  [
    'library/nextcloud linuxserver/nextcloud nextcloud/all-in-one',
    {
      oneway: 'major',
      steps: 'major',
      last: true,
      docs: 'https://docs.nextcloud.com/server/latest/admin_manual/maintenance/upgrade.html',
    },
  ],
  [
    'immich-app/immich-server immich-app/immich-machine-learning',
    { oneway: 'every', docs: 'https://docs.immich.app/install/upgrading/' },
  ],
  ['immich-app/postgres tensorchord/pgvecto-rs', { stay: true, docs: 'https://docs.immich.app/install/upgrading/' }],
  [
    'goauthentik/server beryju/authentik',
    { oneway: 'every', steps: 'minor', last: true, docs: 'https://docs.goauthentik.io/install-config/upgrade/' },
  ],
  ['gitea/gitea gitea', { oneway: 'minor', docs: 'https://docs.gitea.com/installation/upgrade-from-gitea' }],
  ['forgejo/forgejo', { oneway: 'minor', docs: 'https://forgejo.org/docs/latest/admin/upgrade/' }],
  [
    'gitlab/gitlab-ce gitlab/gitlab-ee',
    { oneway: 'minor', steps: 'major', last: true, docs: 'https://docs.gitlab.com/update/upgrade_paths/' },
  ],
  [
    'jellyfin/jellyfin linuxserver/jellyfin',
    { oneway: 'minor', docs: 'https://jellyfin.org/docs/general/administration/backup-and-restore/' },
  ],
  [
    'home-assistant/home-assistant homeassistant/home-assistant linuxserver/homeassistant',
    { oneway: 'minor', docs: 'https://www.home-assistant.io/common-tasks/container/' },
  ],
  [
    'paperless-ngx/paperless-ngx',
    { oneway: 'major', last: true, docs: 'https://docs.paperless-ngx.com/administration/' },
  ],
  ['longhorn', { oneway: 'every', steps: 'minor', docs: 'https://longhorn.io/docs/latest/deploy/upgrade/' }],
  ['rancher/k3s', { oneway: 'minor', steps: 'minor', docs: 'https://docs.k3s.io/upgrades' }],
];
const byPath = new Map(rules.flatMap(([paths, rule]) => paths.split(' ').map((path) => [path, rule] as const)));
export const knownRule = (path: string) => byPath.get(path);

const successors: Record<string, string> = {
  'fallenbagel/jellyseerr': 'ghcr.io/seerr-team/seerr',
  'sctx/overseerr': 'ghcr.io/seerr-team/seerr',
  'linuxserver/overseerr': 'ghcr.io/seerr-team/seerr',
};
export const successorOf = (path: string) => successors[path];
