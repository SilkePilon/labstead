import { type Draft, isIp, isTailnetName, reachOf, type route } from '@labstead/sdk';
import type { Snapshot } from '../live/cluster.ts';
import type { Ingress, Node, Service } from '../live/types.ts';
import type { AppDraft } from './apps.ts';
import type { Grouped } from './groups.ts';
import { addressesOf } from './machines.ts';

export type RouteDraft = Draft<typeof route>;
type Reach = RouteDraft['reach'];

export interface TunnelRule {
  host: string;
  service?: string;
}

function wayIn(
  host: string,
  className: string | undefined,
  entries: string[],
  marks: Record<string, string>,
  tunnelled: boolean,
): Reach {
  if (/tailscale/.test(className ?? '') || [host, ...entries].some(isTailnetName))
    return marks['tailscale.com/funnel'] === 'true' ? 'public' : 'private';
  const isTunnel =
    /cloudflare|ngrok/.test(className ?? '') || entries.some((entry) => /cfargotunnel\.com$/.test(entry));
  return reachOf({ host, entries, tunnelled: tunnelled || isTunnel });
}

const single = /auth-url|forward-?auth|oauth|authelia|authentik|sso|oidc|keycloak|pomerium/i;
function protectionOf(route: Ingress): RouteDraft['protection'] {
  const text = [...route.middlewares, route.marks['traefik.ingress.kubernetes.io/router.middlewares'] ?? ''].join(' ');
  if (route.marks['nginx.ingress.kubernetes.io/auth-url'] || single.test(text)) return 'single';
  if (route.marks['nginx.ingress.kubernetes.io/auth-type'] || /basic-?auth|digest-?auth/i.test(text)) return 'password';
  return undefined;
}

const isEncrypted = (route: Ingress, host: string, snapshot: Snapshot): boolean => {
  if (route.secure === 'all') return true;
  if (
    route.secure !== 'none' &&
    route.secure.some((name) => name === host || (name.startsWith('*.') && host.endsWith(name.slice(1))))
  )
    return true;
  if (
    /tailscale|cloudflare/.test(route.className ?? '') ||
    route.marks['traefik.ingress.kubernetes.io/router.tls'] === 'true'
  )
    return true;
  if (/websecure/.test(route.marks['traefik.ingress.kubernetes.io/router.entrypoints'] ?? '')) return true;
  return route.parents.some((parent) => {
    const [space, name, section] = parent.split('/');
    const gateway = snapshot.gateways.find((one) => one.space === space && one.name === name);
    return (
      gateway?.listeners.some(
        (listener) => (!section || listener.name === section) && /HTTPS|TLS/.test(listener.protocol),
      ) ?? false
    );
  });
};

interface Context {
  snapshot: Snapshot;
  grouped: Grouped;
  apps: ReadonlyMap<string, AppDraft>;
  tunnels: TunnelRule[];
}

const controllerImage = /(traefik|ingress-nginx|nginx-ingress|haproxy|envoy|contour|kong|cilium|istio|caddy)/i;

function targetOf(
  { snapshot, grouped, apps }: Context,
  space: string,
  service: string | undefined,
  port: string | undefined,
) {
  if (!service) return {};
  const found = snapshot.services.find((one) => one.space === space && one.name === service);
  const unit = grouped.behind.get(`${space}/${service}`)?.[0];
  const app = unit && grouped.byUnit.get(unit.key)?.id;
  const inside = found?.ports.find((one) => one.name === port || String(one.inside) === port) ?? found?.ports[0];
  return {
    app,
    state: app ? apps.get(app)?.state : undefined,
    target: inside ? `${service}.${space}.svc:${inside.inside}` : `${service}.${space}.svc`,
  };
}

const entriesFor = (route: Ingress, snapshot: Snapshot): string[] => {
  if (route.entries.length > 0) return route.entries;
  const gateways = route.parents.map((parent) =>
    snapshot.gateways.find(
      ({ space, name }) => parent === `${space}/${name}` || parent.startsWith(`${space}/${name}/`),
    ),
  );
  const own = gateways.flatMap((gateway) => gateway?.entries ?? []);
  if (own.length > 0 || route.source !== 'IngressRoute') return own;
  return snapshot.services
    .filter(({ name, type }) => type === 'LoadBalancer' && /traefik/.test(name))
    .flatMap(({ entries }) => entries);
};

const nameRoute = (host: string, path: string | undefined) => `${host}${path && path !== '/' ? path : ''}`;

function webRoutes(context: Context): RouteDraft[] {
  const { snapshot, tunnels } = context;
  const standard =
    snapshot.ingressClasses.find((one) => one.standard)?.name ??
    (snapshot.ingressClasses.length === 1 ? snapshot.ingressClasses[0]!.name : undefined);
  const found = new Map<string, RouteDraft>();
  for (const route of [...snapshot.ingresses, ...snapshot.httpRoutes, ...snapshot.ingressRoutes]) {
    const className = route.className ?? (route.source === 'Ingress' ? standard : undefined);
    const entries = entriesFor(route, snapshot);
    for (const rule of route.rules) {
      const host = rule.host || entries.find((entry) => !isIp(entry)) || entries[0];
      if (!host || rule.service === undefined) continue;
      const id = `${route.source}/${route.space}/${route.name}/${nameRoute(rule.host || '*', rule.path)}`;
      const { app, state, target } = targetOf(context, rule.serviceSpace ?? route.space, rule.service, rule.port);
      const encrypted = isEncrypted(route, host, snapshot);
      found.set(id, {
        id,
        name: nameRoute(host, rule.path),
        app,
        link: `${encrypted ? 'https' : 'http'}://${nameRoute(host.replace('*.', ''), rule.path)}`,
        state: state ?? 'down',
        host,
        path: rule.path,
        target,
        reach: wayIn(
          host,
          className,
          entries,
          route.marks,
          tunnels.some((tunnel) => tunnel.host === host),
        ),
        protection: protectionOf(route),
        encrypted,
      });
    }
  }
  return [...found.values()];
}

const webPort = new Set([80, 443, 3000, 8000, 8080, 8443, 9000]);
function serviceRoutes(context: Context, nodes: Node[]): RouteDraft[] {
  const { snapshot, grouped, apps } = context;
  const first = nodes.map((node) => addressesOf(node, 'InternalIP')[0]).find(Boolean);
  const entry = (service: Service): string[] =>
    service.entries.length > 0 ? service.entries : service.type === 'NodePort' && first ? [first] : [];
  return snapshot.services
    .filter(({ type }) => type === 'LoadBalancer' || type === 'NodePort')
    .flatMap((service) => {
      const unit = grouped.behind.get(`${service.space}/${service.name}`)?.[0];
      const group = unit && grouped.byUnit.get(unit.key);
      if (!group || (group.system && unit.images.some(({ image }) => controllerImage.test(image)))) return [];
      const hosts = entry(service);
      const host = hosts.find((one) => !isIp(one)) ?? hosts[0];
      if (!host) return [];
      return service.ports.map((port): RouteDraft => {
        const outside = service.type === 'NodePort' ? port.outside : port.inside;
        const web = webPort.has(port.inside) || /http|web/.test(port.name ?? '');
        return {
          id: `Service/${service.space}/${service.name}/${port.inside}/${port.protocol}`,
          name: `${host}:${outside}`,
          app: group.id,
          ...(web
            ? {
                link: `${port.inside === 443 || /https/.test(port.name ?? '') ? 'https' : 'http'}://${host}:${outside}`,
              }
            : {}),
          state: apps.get(group.id)?.state ?? 'down',
          host: `${host}:${outside}`,
          target: `${service.name}.${service.space}.svc:${port.inside}`,
          reach: wayIn(host, service.loadBalancerClass, hosts, service.marks, false),
          encrypted: isTailnetName(host) || undefined,
        };
      });
    });
}

export const readRoutes = (context: Context): RouteDraft[] => [
  ...webRoutes(context),
  ...serviceRoutes(context, context.snapshot.nodes),
];

const widest: Record<NonNullable<Reach>, number> = { public: 2, private: 1, local: 0 };
export function addRoutes(apps: AppDraft[], routes: RouteDraft[]): void {
  const byApp = Map.groupBy(
    routes.filter(({ app }) => app),
    ({ app }) => app!,
  );
  for (const app of apps) {
    const own = byApp.get(app.id);
    if (!own) continue;
    const score = (one: RouteDraft) =>
      (one.id.startsWith('Service/') ? 0 : 10) +
      (one.encrypted ? 3 : 0) +
      (one.reach ? widest[one.reach] : 0) +
      (one.path && one.path !== '/' ? -2 : 0);
    const best = own.filter(({ link, host }) => link && !host.includes('*')).sort((a, b) => score(b) - score(a))[0];
    if (best?.link) app.link = best.link;
    const hosts = own.filter(({ id }) => !id.startsWith('Service/')).map(({ host }) => host);
    if (hosts.length > 0) app.hosts = [...new Set(hosts)];
  }
}
