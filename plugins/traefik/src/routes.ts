import { type Draft, reachOf, type route } from '@labstead/sdk';
import {
  type Config,
  type EntryPoint,
  type Middleware,
  optional,
  pathOf,
  type Router,
  type Service,
  type TraefikLab,
} from './api.ts';
import { type Counted, readTraffic, type Traffic } from './metrics.ts';
import { type Place, placesOf } from './rule.ts';

type Route = Draft<typeof route>;
interface Scene {
  place: string;
  config: Config;
  points: Map<string, EntryPoint>;
  counted: Counted | undefined;
}

const signIn = /oidc|oauth|forward-?auth|authelia|authentik|keycloak|pomerium|sso|saml/i;
const gatekeeper = /crowdsec|bouncer|geo-?block|fail2ban/i;
const ENTRY_POINTS_KEPT = 10 * 60_000;
let kept: { at: number; points: Map<string, EntryPoint> } | undefined;

const providerOf = (name: string) => name.split('@').at(-1);
const fullName = (name: string, owner: string) => (name.includes('@') ? name : `${name}@${providerOf(owner)}`);

function protectionOf(names: string[], middlewares: Record<string, Middleware>, depth = 0): Route['protection'] {
  const found = names.map((name): Route['protection'] => {
    const one = middlewares[name];
    if (!one || depth > 5) return 'none';
    const inner = one.chain?.middlewares?.map((part) => fullName(part, name));
    if (inner) return protectionOf(inner, middlewares, depth + 1);
    if (one.forwardAuth) return gatekeeper.test(`${name} ${one.forwardAuth.address}`) ? 'none' : 'single';
    if (one.basicAuth || one.digestAuth) return 'password';
    return Object.keys(one.plugin ?? {}).some((plugin) => signIn.test(`${plugin} ${name}`)) ? 'single' : 'none';
  });
  return (['single', 'password'] as const).find((way) => found.includes(way)) ?? 'none';
}

function stateOf({ status }: Router, service: Service | undefined): Route['state'] {
  if (status === 'disabled') return 'down';
  if (service?.loadBalancer && !service.loadBalancer.servers?.length) return 'down';
  const servers = Object.values(service?.serverStatus ?? {});
  return servers.length > 0 && servers.every((one) => one === 'DOWN') ? 'down' : 'running';
}
const targetOf = (service: Service | undefined) => {
  const [first] = service?.loadBalancer?.servers ?? [];
  return first?.url ?? first?.address;
};
const portOf = (point: EntryPoint | undefined) => point?.address.match(/:(\d+)/)?.[1];
const ipOf = (point: EntryPoint | undefined) => point?.address.replace(/:\d+(\/\w+)?$/, '').replace(/^\[|\]$/g, '');

function trafficOf(name: string, router: Router, { config, counted }: Scene): Partial<Traffic> {
  if (!counted) return {};
  if (counted.routers.size > 0) return counted.routers.get(name) ?? { requests: 0, errors: 0 };
  const service = fullName(router.service ?? '', name);
  const users = Object.entries(config.routers ?? {}).filter(
    ([owner, one]) => fullName(one.service ?? '', owner) === service,
  );
  return users.length === 1 ? (counted.services.get(service) ?? { requests: 0, errors: 0 }) : {};
}

const pathed = ({ host, path }: Place) => `${host}${path ?? ''}`;
const isOwn = (name: string) => providerOf(name) === 'internal';

function webRoutes(scene: Scene): Route[] {
  const { config, points } = scene;
  const found = new Map<string, Route>();
  for (const [name, router] of Object.entries(config.routers ?? {})) {
    if (isOwn(name)) continue;
    const service = config.services?.[fullName(router.service ?? '', name)];
    const entries = (router.entryPoints ?? router.using ?? []).flatMap((one) => points.get(one) ?? []);
    const middlewares = [...entries.flatMap(({ http }) => http?.middlewares ?? []), ...(router.middlewares ?? [])];
    const encrypted = router.tls !== undefined;
    for (const place of placesOf(router.rule ?? '')) {
      const id = pathed(place);
      const before = found.get(id);
      const traffic = trafficOf(name, router, scene);
      const requests = sum(before?.requests, traffic.requests);
      const errors = sum(before?.errors, traffic.errors);
      if (before && (before.encrypted || !encrypted)) {
        found.set(id, { ...before, requests, errors });
        continue;
      }
      found.set(id, {
        id,
        name: id,
        ...place,
        link: place.host.includes('*') ? undefined : `${encrypted ? 'https' : 'http'}://${id}`,
        state: stateOf(router, service),
        target: targetOf(service),
        reach: reachOf({ host: place.host, entries: entries.flatMap((one) => ipOf(one) || []) }),
        protection: protectionOf(
          middlewares.map((one) => fullName(one, name)),
          config.middlewares ?? {},
        ),
        encrypted,
        requests,
        errors,
      });
    }
  }
  return [...found.values()];
}
const sum = (a: number | undefined, b: number | undefined) =>
  a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0);

function portRoutes(
  { place, points }: Scene,
  protocol: 'tcp' | 'udp',
  routers: Record<string, Router> = {},
  services: Record<string, Service> = {},
): Route[] {
  return Object.entries(routers).flatMap(([name, router]) => {
    const service = services[fullName(router.service ?? '', name)];
    const names = placesOf(router.rule ?? '').flatMap(({ host }) => (host === '*' ? [] : [host]));
    return (router.entryPoints ?? router.using ?? []).flatMap((entry) => {
      const point = points.get(entry);
      const port = portOf(point);
      if (!port) return [];
      const hosts = names.length ? names : [place];
      return hosts.map((host) => ({
        id: `${protocol}/${name}/${entry}/${host}`,
        name: names.length ? host : `Port ${port}`,
        host: names.length ? host : `${host}:${port}`,
        state: stateOf(router, service),
        target: targetOf(service),
        reach: reachOf({ host, entries: [ipOf(point) ?? ''] }),
        encrypted: router.tls !== undefined,
      }));
    });
  });
}

async function readPoints(lab: TraefikLab): Promise<Map<string, EntryPoint>> {
  if (kept && Date.now() - kept.at < ENTRY_POINTS_KEPT) return kept.points;
  const list = (await optional<EntryPoint[]>(lab, '/api/entrypoints?per_page=100')) ?? [];
  const points = new Map(list.map((point) => [point.name, point]));
  kept = { at: Date.now(), points };
  return points;
}

export async function collectRoutes(lab: TraefikLab): Promise<Route[]> {
  const [config, points, counted] = await Promise.all([
    lab.get<Config | string>(pathOf(lab, '/api/rawdata')),
    readPoints(lab),
    readTraffic(lab),
  ]);
  if (!config || typeof config !== 'object') throw new Error('The configuration of Traefik is not complete');
  const scene: Scene = { place: new URL(lab.config.address).hostname, config, points, counted };
  return [
    ...webRoutes(scene),
    ...portRoutes(scene, 'tcp', config.tcpRouters, config.tcpServices),
    ...portRoutes(scene, 'udp', config.udpRouters, config.udpServices),
  ];
}
