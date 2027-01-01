import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { newSecret, readState, updateState } from '../state.ts';

const hex16 = () => newSecret(16);

const makers: Record<string, () => string> = {
  JELLYFIN_PASSWORD: newSecret,
  SONARR_API_KEY: hex16,
  SONARR_PASSWORD: newSecret,
  RADARR_API_KEY: hex16,
  RADARR_PASSWORD: newSecret,
  PROWLARR_API_KEY: hex16,
  PROWLARR_PASSWORD: newSecret,
  QBITTORRENT_PASSWORD: newSecret,
  PIHOLE_PASSWORD: newSecret,
  ADGUARD_PASSWORD: newSecret,
  GRAFANA_PASSWORD: newSecret,
  UPTIME_KUMA_PASSWORD: newSecret,
  HOMEASSISTANT_PASSWORD: newSecret,
  MQTT_PASSWORD: newSecret,
  VAULTWARDEN_ADMIN_TOKEN: hex16,
  PORTAINER_PASSWORD: newSecret,
  DOCKGE_PASSWORD: newSecret,
  WATCHTOWER_TOKEN: hex16,
  NTFY_PASSWORD: newSecret,
  LINKDING_PASSWORD: newSecret,
  PAPERLESS_PASSWORD: newSecret,
  PAPERLESS_DB_PASSWORD: newSecret,
  PAPERLESS_SECRET_KEY: hex16,
  NEXTCLOUD_PASSWORD: newSecret,
  NEXTCLOUD_DB_PASSWORD: newSecret,
  NPM_PASSWORD: newSecret,
  TUNNEL_TOKEN: () => 'expired',
};

export type Secrets = Record<string, string>;

export async function loadSecrets(): Promise<Secrets> {
  const known: Secrets = (await readState()).docker?.secrets ?? {};
  const secrets = Object.fromEntries(Object.entries(makers).map(([name, make]) => [name, known[name] ?? make()]));
  await updateState((state) => {
    state.docker = { ...state.docker, secrets };
  });
  return secrets;
}

export function qbittorrentHash(password: string): string {
  const salt = randomBytes(16);
  const hash = pbkdf2Sync(password, salt, 100_000, 64, 'sha512');
  return `${salt.toString('base64')}:${hash.toString('base64')}`;
}

export function mosquittoHash(password: string): string {
  const salt = randomBytes(12);
  const hash = pbkdf2Sync(password, salt, 101, 64, 'sha512');
  return `$7$101$${salt.toString('base64')}$${hash.toString('base64')}`;
}
