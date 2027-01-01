import type { Any } from '../../_media/api.ts';
import { readAll } from './api.ts';

const MOST_PAGES = 5;
const builtIn = /^(account|account-console|admin-cli|broker|realm-management|security-admin-console|.+-realm)$/;

interface Client {
  clientId: string;
  enabled: boolean;
  bearerOnly?: boolean;
  serviceAccountsEnabled?: boolean;
  standardFlowEnabled?: boolean;
  baseUrl?: string;
  rootUrl?: string;
  redirectUris?: string[];
}

const placeOf = ({ baseUrl, rootUrl, redirectUris = [] }: Client) => {
  const address = [baseUrl, rootUrl, ...redirectUris].find((one) => /^https?:\/\/[^*/]+(\/|$)/.test(one ?? ''));
  return address && new URL(address.replace(/\*.*$/, '')).host.toLowerCase();
};

export async function readApps(lab: Any) {
  const clients = (await readAll<Client>(lab, '/clients', {}, MOST_PAGES)).filter(
    ({ clientId, enabled, bearerOnly, standardFlowEnabled }) =>
      enabled && !bearerOnly && standardFlowEnabled !== false && !builtIn.test(clientId),
  );
  const hosts = new Set(clients.map(placeOf).filter((host) => host !== undefined));
  return { apps: clients.length, hosts: [...hosts] };
}
