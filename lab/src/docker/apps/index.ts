import { readState, updateState } from '../../state.ts';
import { optionalStacks } from '../groups.ts';
import { localPort } from '../host.ts';
import type { Secrets } from '../secrets.ts';
import { setUpProwlarr, setUpRadarr, setUpSonarr } from './arr.ts';
import { addressesOf, type Details, ready, type SetUp } from './context.ts';
import { setUpAdguard, setUpPihole } from './dns.ts';
import { setUpHomeAssistant, setUpMosquitto } from './home.ts';
import { setUpJellyfin } from './jellyfin.ts';
import { makeMediaFiles } from './media-files.ts';
import { setUpGrafana, setUpUptimeKuma } from './monitoring.ts';
import { setUpQbittorrent } from './qbittorrent.ts';
import { setUpSeerr } from './seerr.ts';
import {
  setUpDockge,
  setUpLinkding,
  setUpNextcloud,
  setUpNginxProxyManager,
  setUpNtfy,
  setUpPaperless,
  setUpPortainer,
  setUpVaultwarden,
} from './tools.ts';

type Step = { app: string; stack: string; run: SetUp };

const only =
  (port: number, path: string, statuses?: number[]): SetUp =>
  async () => {
    await ready(port, path, statuses);
    return addressesOf(port);
  };

const mediaSteps: Step[][] = [
  [
    { app: 'jellyfin', stack: 'media', run: setUpJellyfin },
    { app: 'qbittorrent', stack: 'media', run: setUpQbittorrent },
  ],
  [
    { app: 'sonarr', stack: 'media', run: setUpSonarr },
    { app: 'radarr', stack: 'media', run: setUpRadarr },
  ],
  [
    { app: 'prowlarr', stack: 'media', run: setUpProwlarr },
    { app: 'seerr', stack: 'media', run: setUpSeerr },
  ],
];

const otherSteps: Step[] = [
  {
    app: 'traefik',
    stack: 'proxy',
    run: async () => ({ ...(await only(8080, '/api/version')({})), proxy: addressesOf(80) }),
  },
  { app: 'pihole', stack: 'dns', run: setUpPihole },
  { app: 'adguard', stack: 'dns', run: setUpAdguard },
  { app: 'uptime-kuma', stack: 'monitoring', run: setUpUptimeKuma },
  { app: 'grafana', stack: 'monitoring', run: setUpGrafana },
  { app: 'prometheus', stack: 'monitoring', run: only(9090, '/-/ready') },
  { app: 'node-exporter', stack: 'monitoring', run: only(9100, '/') },
  { app: 'cadvisor', stack: 'monitoring', run: only(8088, '/healthz') },
  { app: 'homeassistant', stack: 'home', run: setUpHomeAssistant },
  { app: 'mosquitto', stack: 'home', run: setUpMosquitto },
  { app: 'vaultwarden', stack: 'passwords', run: setUpVaultwarden },
  { app: 'homepage', stack: 'homepage', run: only(3010, '/') },
  { app: 'portainer', stack: 'portainer', run: setUpPortainer },
  { app: 'dockge', stack: 'dockge', run: setUpDockge },
  {
    app: 'watchtower',
    stack: 'watchtower',
    run: async (secrets) => ({
      ...(await only(8083, '/v1/metrics', [200, 401])(secrets)),
      token: secrets.WATCHTOWER_TOKEN,
    }),
  },
  { app: 'ntfy', stack: 'ntfy', run: setUpNtfy },
  { app: 'linkding', stack: 'links', run: setUpLinkding },
  { app: 'memos', stack: 'notes', run: only(5230, '/') },
  { app: 'it-tools', stack: 'proxy', run: only(8085, '/') },
  { app: 'paperless', stack: 'documents', run: setUpPaperless },
  { app: 'nextcloud', stack: 'files', run: setUpNextcloud },
  { app: 'nginx-proxy-manager', stack: 'npm', run: setUpNginxProxyManager },
  {
    app: 'caddy',
    stack: 'caddy',
    run: async (secrets) => ({ ...(await only(8089, '/')(secrets)), adminUrl: `http://127.0.0.1:${localPort(2019)}` }),
  },
];

export const optionalApps = otherSteps.filter(({ stack }) => optionalStacks.includes(stack));

export async function setUpApps(stacks: string[], secrets: Secrets): Promise<void> {
  const done: Record<string, Details> = (await readState()).docker?.apps ?? {};
  const failures: string[] = [];
  const perform = async ({ app, stack, run }: Step) => {
    if (!stacks.includes(stack) || done[app]) return;
    try {
      const details = await run(secrets);
      await updateState((state) => {
        state.docker.apps = { ...state.docker.apps, [app]: details };
      });
      console.log(`set up ${app}`);
    } catch (error) {
      failures.push(`${app}: ${error instanceof Error ? error.message : error}`);
    }
  };
  const media = async () => {
    if (!done.jellyfin) await makeMediaFiles();
    for (const steps of mediaSteps) await Promise.all(steps.map(perform));
  };
  await Promise.all([media(), ...otherSteps.map(perform)]);
  if (failures.length > 0) throw new Error(`Some apps are not set up:\n${failures.join('\n')}`);
}
