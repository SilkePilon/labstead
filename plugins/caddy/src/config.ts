import { type Draft, reachOf, type route } from '@labstead/sdk';

export type Route = Draft<typeof route>;
type Protection = Route['protection'];
interface Handler {
  handler: string;
  routes?: Rule[];
  upstreams?: { dial?: string }[];
  providers?: Record<string, unknown>;
  rewrite?: { method?: string; uri?: string };
  handle_response?: unknown[];
  headers?: { Location?: string[] };
  transport?: { tls?: object };
}
interface Rule {
  match?: { host?: string[]; path?: string[] }[];
  handle?: Handler[];
}
interface Server {
  listen?: string[];
  routes?: Rule[];
  automatic_https?: { disable?: boolean };
  tls_connection_policies?: unknown[];
}
export interface Config {
  apps?: { http?: { servers?: Record<string, Server> } };
}
interface Leaf {
  hosts: string[];
  path?: string;
  targets: string[];
  protection: NonNullable<Protection>;
}
interface Inherited {
  hosts: string[];
  path?: string;
  protection: NonNullable<Protection>;
}

const DEEPEST = 12;
const gatekeeper = /crowdsec|bouncer/i;
const signIn = /authorizer|authenticator|security|oidc|oauth|saml|jwt|forward_?auth/i;
const order = ['none', 'password', 'twoFactor', 'single'] as const;
const stronger = (a: NonNullable<Protection>, b: NonNullable<Protection>) =>
  order.indexOf(a) >= order.indexOf(b) ? a : b;

const pathOf = (paths: string[] | undefined) => {
  const path = paths?.[0]?.replace(/\*+$/, '').replace(/\/+$/, '');
  return path?.startsWith('/') ? path : undefined;
};
const isSignIn = ({ rewrite, handle_response: answers }: Handler) =>
  Boolean(answers?.length && rewrite?.uri && rewrite.method === 'GET');

function guardOf(one: Handler): NonNullable<Protection> {
  if (one.handler === 'authentication') {
    const names = Object.keys(one.providers ?? {});
    return names.every((name) => name === 'http_basic') ? 'password' : 'single';
  }
  if (one.handler === 'reverse_proxy')
    return isSignIn(one) && !gatekeeper.test(JSON.stringify(one.upstreams ?? [])) ? 'single' : 'none';
  return signIn.test(one.handler) && !gatekeeper.test(one.handler) ? 'single' : 'none';
}
const addressOf = ({ upstreams, transport }: Handler) =>
  (upstreams ?? []).flatMap(({ dial }) => (dial ? [`${transport?.tls ? 'https' : 'http'}://${dial}`] : []));

function leavesOf(rules: Rule[], above: Inherited, depth = 0): Leaf[] {
  let { protection } = above;
  return rules.flatMap(({ match, handle = [] }) => {
    const hosts = match?.flatMap(({ host }) => host ?? []) ?? [];
    const path = pathOf(match?.flatMap((one) => one.path ?? []));
    const isOpen = !match?.length;
    const own = {
      hosts: hosts.length ? hosts : above.hosts,
      path: path ?? above.path,
      protection,
    };
    const found: Leaf[] = [];
    for (const one of handle) {
      const guard = guardOf(one);
      if (guard !== 'none') own.protection = stronger(own.protection, guard);
      if (one.handler === 'subroute' && depth < DEEPEST) found.push(...leavesOf(one.routes ?? [], own, depth + 1));
      else if (one.handler === 'reverse_proxy' && !isSignIn(one)) found.push({ ...own, targets: addressOf(one) });
      else if (one.handler === 'file_server') found.push({ ...own, targets: [] });
      else if (one.handler === 'static_response' && one.headers?.Location?.[0])
        found.push({ ...own, targets: [one.headers.Location[0].replace(/\{.*$/, '')] });
    }
    if (isOpen) protection = own.protection;
    if (!found.length && hosts.length && depth === 0) found.push({ ...own, targets: [] });
    return found;
  });
}

const portOf = (listen: string) => listen.match(/:(\d+)$/)?.[1];
const ipOf = (listen: string) =>
  listen
    .replace(/^\w+\//, '')
    .replace(/:\d+(-\d+)?$/, '')
    .replace(/^\[|\]$/g, '');
const tidy = (target: string | undefined) => target?.replace(/^http:\/\/(.+):443$/, 'https://$1:443');

export function routesOf(
  { apps }: Config,
  place: string | undefined,
  isHealthy: (upstream: string) => boolean,
): Route[] {
  const found = new Map<string, Route>();
  for (const { listen = [], routes = [], automatic_https: auto, tls_connection_policies: policies } of Object.values(
    apps?.http?.servers ?? {},
  )) {
    const ports = listen.flatMap((one) => portOf(one) ?? []);
    const isPlain = ports.every((port) => port === '80');
    const encrypted = Boolean(policies?.length) || (!isPlain && !auto?.disable && ports.includes('443'));
    const usual = ports.some((port) => port === '443' || port === '80');
    const leaves = leavesOf(routes, { hosts: [], protection: 'none' });
    for (const { hosts, path, targets, protection } of leaves) {
      const names = hosts.length ? hosts : place && !usual ? [place] : [];
      for (const name of names) {
        const host = usual ? name : `${name}:${ports[0]}`;
        const id = `${host}${path ?? ''}`;
        if (found.has(id) && (found.get(id)!.encrypted || !encrypted)) continue;
        const upstreams = targets.map((target) => target.replace(/^https?:\/\//, ''));
        found.set(id, {
          id,
          name: hosts.length ? id : `Port ${ports[0]}${path ?? ''}`,
          host,
          path,
          link: name.includes('*') ? undefined : `${encrypted ? 'https' : 'http'}://${id}`,
          state: upstreams.length && !upstreams.some(isHealthy) ? 'down' : 'running',
          target: tidy(targets[0]),
          reach: reachOf({ host: name, entries: listen.map(ipOf) }),
          protection,
          encrypted,
        });
      }
    }
  }
  return [...found.values()];
}
