import type { Labels } from '../engine/types.ts';

export const compose = {
  project: 'com.docker.compose.project',
  service: 'com.docker.compose.service',
  number: 'com.docker.compose.container-number',
  folder: 'com.docker.compose.project.working_dir',
  files: 'com.docker.compose.project.config_files',
  envFiles: 'com.docker.compose.project.environment_file',
  needs: 'com.docker.compose.depends_on',
  hash: 'com.docker.compose.config-hash',
  oneoff: 'com.docker.compose.oneoff',
  volume: 'com.docker.compose.volume',
  hook: 'com.docker.compose.hook',
} as const;
const swarm = {
  stack: 'com.docker.stack.namespace',
  service: 'com.docker.swarm.service.name',
  task: 'com.docker.swarm.task.name',
};
const unit = 'PODMAN_SYSTEMD_UNIT';

export type Origin = 'compose' | 'container' | 'service';

export interface Place {
  origin: Origin;
  project?: string;
  service?: string;
  number?: number;
  needs: { service: string; healthy: boolean }[];
}

const readNeeds = (text = '') =>
  text
    .split(',')
    .filter(Boolean)
    .map((need) => need.split(':'))
    .map(([service = '', condition]) => ({ service, healthy: condition === 'service_healthy' }));

export function readPlace(labels: Labels): Place {
  const project = labels[compose.project] ?? labels['io.podman.compose.project'];
  const service = labels[compose.service] ?? labels['io.podman.compose.service'];
  if (project && service)
    return {
      origin: 'compose',
      project,
      service,
      number: Number(labels[compose.number] ?? 1),
      needs: readNeeds(labels[compose.needs]),
    };
  const stacked = labels[swarm.service];
  if (stacked) {
    const stack = labels[swarm.stack];
    const name = stack && stacked.startsWith(`${stack}_`) ? stacked.slice(stack.length + 1) : stacked;
    const number = Number(labels[swarm.task]?.slice(stacked.length + 1).split('.')[0]);
    return {
      origin: 'service',
      ...(stack ? { project: stack } : {}),
      service: name,
      ...(number > 0 ? { number } : {}),
      needs: [],
    };
  }
  return { origin: labels[unit] ? 'service' : 'container', needs: [] };
}

export const systemdUnit = (labels: Labels): string | undefined => labels[unit];
export const isOneOff = (labels: Labels) => labels[compose.oneoff] === 'True' || compose.hook in labels;
export const swarmService = (labels: Labels): string | undefined => labels['com.docker.swarm.service.id'];

export interface Given {
  name?: string;
  about?: string;
  group?: string;
  logo?: string;
  icon?: string;
  link?: string;
}

const pick = (labels: Labels, ...names: string[]) => names.map((name) => labels[name]?.trim()).find(Boolean);

export function readLogo(icon: string | undefined): string | undefined {
  if (!icon || /^(mdi|si)[-:]/.test(icon)) return undefined;
  const name = icon
    .split(/[?#]/)[0]!
    .split('/')
    .at(-1)!
    .replace(/^(sh|di|hl)[-:]/, '')
    .replace(/\.(png|svg|webp|jpe?g|ico)$/i, '');
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return slug || undefined;
}

export function readGiven(labels: Labels): Given {
  const name = pick(labels, 'homepage.name', 'glance.name', 'flame.name');
  const about = pick(labels, 'homepage.description', 'glance.description');
  const group = pick(labels, 'homepage.group');
  const icons = ['homarr.icon', 'homepage.icon', 'glance.icon', 'net.unraid.docker.icon'];
  const logo = readLogo(pick(labels, ...icons));
  const icon = icons.map((one) => labels[one]?.trim()).find((text) => /^https?:\/\//i.test(text ?? ''));
  const link = pick(labels, 'homepage.href', 'glance.url', 'flame.url');
  return {
    ...(name ? { name } : {}),
    ...(about ? { about } : {}),
    ...(group ? { group } : {}),
    ...(logo ? { logo } : {}),
    ...(icon ? { icon } : {}),
    ...(link && /^https?:\/\//.test(link) ? { link } : {}),
  };
}

export const unraidPage = (labels: Labels): string | undefined => labels['net.unraid.docker.webui'] || undefined;

export interface Site {
  host: string;
  secure: boolean;
  port?: number;
}

function traefikSites(labels: Labels): Site[] {
  if (labels['traefik.enable'] === 'false') return [];
  const ports = Object.entries(labels).filter(([name]) =>
    /^traefik\.http\.services\.[^.]+\.loadbalancer\.server\.port$/.test(name),
  );
  const port = ports.length === 1 ? Number(ports[0]![1]) : undefined;
  return Object.entries(labels).flatMap(([name, rule]) => {
    const router = /^traefik\.http\.routers\.([^.]+)\.rule$/.exec(name)?.[1];
    if (!router) return [];
    const of = (key: string) => labels[`traefik.http.routers.${router}.${key}`];
    const secure =
      of('tls') === 'true' ||
      Object.keys(labels).some((key) => key.startsWith(`traefik.http.routers.${router}.tls.`)) ||
      /secure|https|443/i.test(of('entrypoints') ?? of('entryPoints') ?? '');
    const hosts = [...rule.matchAll(/\bHost\(([^)]*)\)/gi)].flatMap(([, list = '']) =>
      list.split(/,|\|\|/).map((host) => host.replace(/[`"'\s]/g, '')),
    );
    return hosts
      .filter((host) => host.includes('.') && !host.includes('$'))
      .map((host) => ({ host, secure, ...(port ? { port } : {}) }));
  });
}

function caddySites(labels: Labels): Site[] {
  return Object.entries(labels)
    .filter(([name]) => /^caddy(_\d+)?$/.test(name))
    .flatMap(([, text]) => text.split(/[\s,]+/))
    .filter((host) => /^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?$/i.test(host))
    .map((host) => ({ host: host.replace(/^https?:\/\//, ''), secure: !host.startsWith('http://') }));
}

export const readSites = (labels: Labels): Site[] => [...traefikSites(labels), ...caddySites(labels)];
