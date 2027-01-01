import type { Any } from '../../_media/api.ts';
import { readAll } from './api.ts';

interface App {
  slug: string;
  name: string;
  provider: number | null;
  launch_url?: string | null;
}
interface ProxyProvider {
  external_host: string;
  mode: string;
  assigned_application_slug: string | null;
  outpost_set: string[];
}

const DOMAIN = 'forward_domain';
const placeOf = (address: string | null | undefined) => {
  if (!address || !/^https?:\/\//.test(address)) return undefined;
  return new URL(address).host.toLowerCase();
};

export async function readApps(lab: Any) {
  const [apps, proxies] = await Promise.all([
    readAll<App>(lab, 'core/applications/'),
    readAll<ProxyProvider>(lab, 'providers/proxy/'),
  ]);
  const covered = proxies
    .filter(({ mode, assigned_application_slug, outpost_set }) => {
      return mode !== DOMAIN && assigned_application_slug && outpost_set.length > 0;
    })
    .map(({ external_host }) => placeOf(external_host));
  const proxied = new Set(proxies.map(({ assigned_application_slug }) => assigned_application_slug));
  const own = apps
    .filter(({ provider, slug }) => provider !== null && !proxied.has(slug))
    .map(({ launch_url }) => placeOf(launch_url));
  const hosts = new Set([...covered, ...own].filter((host) => host !== undefined));
  return { apps: apps.filter(({ provider }) => provider !== null).length, hosts: [...hosts] };
}
