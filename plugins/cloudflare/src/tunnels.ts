import type { Draft, route, tunnel } from '@labstead/sdk';
import { type AccessApp, protectionOf, type Rule, rulesOf } from './access.ts';
import { API, type CloudLab, listOf, readAccounts, readZones, unlessRefused, type Zone } from './api.ts';

type Route = Draft<typeof route>;
type Tunnel = Draft<typeof tunnel>;
interface Connection {
  colo_name?: string;
  client_version?: string;
  is_pending_reconnect?: boolean;
  opened_at?: string;
}
interface Seen {
  id: string;
  name: string;
  status?: string;
  config_src?: string;
  connections?: Connection[] | null;
  conns_active_at?: string | null;
  conns_inactive_at?: string | null;
}
interface Ingress {
  hostname?: string;
  path?: string;
  service?: string;
}
interface Configuration {
  result?: { config?: { ingress?: Ingress[] } | null } | null;
}
interface Record {
  name: string;
  content: string;
}
interface Slow {
  at: number;
  zones: Zone[];
  accounts: string[];
  rules: Map<string, Rule[] | undefined>;
  names: Map<string, Ingress[]>;
}

const SLOW = 10 * 60_000;
const DASHBOARD = 'https://dash.cloudflare.com';
const states: { [status: string]: Tunnel['state'] } = {
  healthy: 'running',
  degraded: 'degraded',
  down: 'down',
  inactive: 'stopped',
};
let slow: Slow | undefined;

const timeOf = (text: string | null | undefined) => (text ? Date.parse(text) : undefined);

async function readNames(lab: CloudLab, zones: Zone[], tunnels: Seen[]): Promise<Map<string, Ingress[]>> {
  const names = new Map<string, Ingress[]>();
  if (!tunnels.some(({ config_src: source }) => source !== 'cloudflare')) return names;
  for (const { id } of zones) {
    const query = { type: 'CNAME', per_page: 1000 };
    const records = (await unlessRefused(listOf<Record>(lab, `/zones/${id}/dns_records`, query))) ?? [];
    for (const { name, content } of records) {
      const owner = content.match(/^([\da-f-]{36})\.cfargotunnel\.com$/i)?.[1]?.toLowerCase();
      if (owner) names.set(owner, [...(names.get(owner) ?? []), { hostname: name }]);
    }
  }
  return names;
}

async function readSlow(lab: CloudLab): Promise<Omit<Slow, 'names'>> {
  if (slow && Date.now() - slow.at < SLOW) return slow;
  const zones = await readZones(lab);
  const accounts = await readAccounts(lab, zones);
  const rules = await Promise.all(
    accounts.map(async (id) => {
      const apps = await unlessRefused(listOf<AccessApp>(lab, `/accounts/${id}/access/apps`, { per_page: 100 }));
      return [id, apps && rulesOf(apps)] as const;
    }),
  );
  return { at: Date.now(), zones, accounts, rules: new Map(rules) };
}

async function ingressOf(lab: CloudLab, account: string, seen: Seen): Promise<Ingress[] | undefined> {
  if (seen.config_src !== 'cloudflare') return undefined;
  const answer = await unlessRefused(
    lab.get<Configuration>(`${API}/accounts/${account}/cfd_tunnel/${seen.id}/configurations`),
  );
  return answer?.result?.config?.ingress ?? [];
}

function tunnelOf(account: string, seen: Seen, hosts: number | undefined): Tunnel {
  const open = (seen.connections ?? []).filter((one) => !one.is_pending_reconnect);
  const state = states[seen.status ?? ''] ?? 'stopped';
  const places = [...new Set(open.flatMap(({ colo_name: place }) => place?.replace(/\d+$/, '').toUpperCase() ?? []))];
  return {
    id: seen.id,
    name: seen.name,
    state,
    connections: open.length,
    hosts,
    places: places.length ? places : undefined,
    since: timeOf(state === 'down' ? seen.conns_inactive_at : seen.conns_active_at),
    version: open.find(({ client_version: version }) => version)?.client_version,
    problem: state === 'down' ? 'No connection to Cloudflare' : undefined,
    link: `${DASHBOARD}/${account}/tunnels`,
  };
}

function routeOf(seen: Seen, { hostname, path, service }: Ingress, rules: Rule[] | undefined): Route[] {
  if (!hostname || service?.startsWith('http_status:')) return [];
  const way = path ? `/${path.replace(/^[/^]+/, '').replace(/\$$/, '')}` : undefined;
  const name = `${hostname}${way ?? ''}`;
  return [
    {
      id: `${seen.id}/${name}`,
      name,
      host: hostname,
      path: way,
      link: hostname.includes('*') ? undefined : `https://${name}`,
      target: service,
      state: seen.status === 'down' ? 'down' : seen.status === 'inactive' ? 'stopped' : 'running',
      reach: 'public',
      encrypted: true,
      protection: protectionOf(rules, name),
    },
  ];
}

export async function collectTunnels(lab: CloudLab): Promise<{ tunnel: Tunnel[]; route: Route[] }> {
  const known = await readSlow(lab);
  const listed = await Promise.all(
    known.accounts.map(async (account) => {
      const query = { is_deleted: 'false', per_page: 100 };
      const list = (await unlessRefused(listOf<Seen>(lab, `/accounts/${account}/cfd_tunnel`, query))) ?? [];
      return list.map((seen) => ({ account, seen }));
    }),
  );
  const all = listed.flat();
  const names =
    slow && slow.at === known.at
      ? slow.names
      : await readNames(
          lab,
          known.zones,
          all.map(({ seen }) => seen),
        );
  const isFresh = slow?.at !== known.at;
  for (const { account, seen } of all) {
    if (!isFresh && names.has(seen.id)) continue;
    const ingress = await ingressOf(lab, account, seen);
    if (ingress) names.set(seen.id, ingress);
  }
  slow = { ...known, names };
  const routes = all.map(({ account, seen }) =>
    (names.get(seen.id) ?? []).flatMap((one) => routeOf(seen, one, known.rules.get(account))),
  );
  return {
    tunnel: all.map(({ account, seen }, index) =>
      tunnelOf(account, seen, names.has(seen.id) ? routes[index]!.length : undefined),
    ),
    route: [...new Map(routes.flat().map((one) => [one.id, one])).values()],
  };
}
