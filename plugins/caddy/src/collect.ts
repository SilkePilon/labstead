import { type Route, routesOf } from './config.ts';
import { type CaddyLab, read } from './read.ts';

interface Traffic {
  requests: number;
  errors: number;
}

const LINE = /^caddy_(http_request_duration_seconds_count|reverse_proxy_upstreams_healthy)\{(.*)\} (\S+)$/gm;
const labelOf = (labels: string, name: string) => labels.match(new RegExp(`(?:^|,)${name}="([^"]*)"`))?.[1];

function measure(metrics: string) {
  const traffic = new Map<string, Traffic>();
  const sick = new Set<string>();
  for (const [, name, labels, value] of metrics.matchAll(LINE)) {
    if (name!.startsWith('reverse')) {
      if (Number(value) === 0) sick.add(labelOf(labels!, 'upstream') ?? '');
      continue;
    }
    const host = labelOf(labels!, 'host');
    if (!host) continue;
    const before = traffic.get(host) ?? { requests: 0, errors: 0 };
    const isError = Number(labelOf(labels!, 'code')) >= 500;
    traffic.set(host, {
      requests: before.requests + Number(value),
      errors: before.errors + (isError ? Number(value) : 0),
    });
  }
  return { traffic, sick };
}

export async function collectRoutes(lab: CaddyLab): Promise<Route[]> {
  const { config, metrics } = await read(lab);
  const { traffic, sick } = measure(metrics);
  const place = lab.config.address ? new URL(lab.config.address).hostname : undefined;
  const routes = routesOf(config, place, (upstream) => !sick.has(upstream));
  const shared = Map.groupBy(routes, ({ host }) => host);
  return routes.map((route) =>
    shared.get(route.host)!.length === 1 && traffic.size > 0
      ? { ...route, ...(traffic.get(route.host) ?? { requests: 0, errors: 0 }) }
      : route,
  );
}
