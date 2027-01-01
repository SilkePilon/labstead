import { type Draft, reachOf, type route } from '@labstead/sdk';
import { linkOf, listOf, type ProxyLab } from './api.ts';

type Route = Draft<typeof route>;
interface Row {
  id: number;
  enabled: boolean | number;
  certificate_id?: number | string;
  meta?: { nginx_online?: boolean };
}
interface Named extends Row {
  domain_names: string[];
  access_list_id?: number | string;
  advanced_config?: string;
  npmplus_access_list_ids?: number[];
  npmplus_auth_request?: string;
}
interface Host extends Named {
  forward_scheme: string;
  forward_host: string;
  forward_port: number;
}
interface Redirection extends Named {
  forward_scheme: string;
  forward_domain_name: string;
}
interface Stream extends Row {
  incoming_port: number;
  forwarding_host: string;
  forwarding_port: number;
}
interface AccessList {
  id: number;
  items?: unknown[];
}

const SINGLE_SIGN_ON = /^\s*auth_request\s+(?!off\b)/m;

const stateOf = ({ enabled, meta }: Row): Route['state'] => {
  if (!enabled) return 'stopped';
  return meta?.nginx_online === false ? 'down' : 'running';
};
const isSet = (id: number | string | undefined) => id !== undefined && id !== 0 && id !== '' && id !== '0';
const usually = (row: Row) => ({
  state: stateOf(row),
  encrypted: isSet(row.certificate_id),
  cannot: [row.enabled ? 'turnOn' : 'turnOff'],
});

function protectionOf(row: Named, guarded: Map<string, boolean>) {
  const { access_list_id: list, npmplus_access_list_ids: more = [], npmplus_auth_request: gate = 'none' } = row;
  if (gate !== 'none' || SINGLE_SIGN_ON.test(row.advanced_config ?? '')) return 'single' as const;
  const lists = [list, ...more].filter(isSet);
  if (!lists.length) return 'none' as const;
  return lists.some((id) => guarded.get(String(id))) ? ('password' as const) : undefined;
}

export async function collectRoutes(lab: ProxyLab): Promise<Route[]> {
  const [hosts, redirections, streams, lists] = await Promise.all([
    listOf<Host>(lab, 'proxy-hosts'),
    listOf<Redirection>(lab, 'redirection-hosts'),
    listOf<Stream>(lab, 'streams'),
    listOf<AccessList>(lab, 'access-lists', 'items'),
  ]);
  const guarded = new Map(lists.map(({ id, items }) => [String(id), Boolean(items?.length)]));
  const place = new URL(lab.config.address).hostname;
  return [
    ...hosts.flatMap((row) =>
      row.domain_names.map((host) => ({
        ...usually(row),
        id: `proxy-hosts/${row.id}/${host}`,
        name: host,
        host,
        reach: reachOf({ host }),
        target: `${row.forward_scheme}://${row.forward_host}:${row.forward_port}`,
        protection: protectionOf(row, guarded),
        link: linkOf(lab, 'nginx/proxy'),
      })),
    ),
    ...redirections.flatMap((row) =>
      row.domain_names.map((host) => ({
        ...usually(row),
        id: `redirection-hosts/${row.id}/${host}`,
        name: host,
        host,
        reach: reachOf({ host }),
        target: /^https?$/.test(row.forward_scheme)
          ? `${row.forward_scheme}://${row.forward_domain_name}`
          : row.forward_domain_name,
        link: linkOf(lab, 'nginx/redirection'),
      })),
    ),
    ...streams.map((row) => ({
      ...usually(row),
      id: `streams/${row.id}`,
      name: `Port ${row.incoming_port}`,
      host: `${place}:${row.incoming_port}`,
      reach: reachOf({ host: place }),
      target: `${row.forwarding_host}:${row.forwarding_port}`,
      link: linkOf(lab, 'nginx/stream'),
    })),
  ];
}

export async function turn(lab: ProxyLab, { id }: { id: string }, way: 'enable' | 'disable'): Promise<void> {
  const [kind, number] = id.split('/');
  await lab.post(`/api/nginx/${kind}/${number}/${way}`);
  lab.refresh('routes');
}
