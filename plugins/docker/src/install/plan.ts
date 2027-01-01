import type { AppPlan, Change } from '@labstead/sdk';
import { look, type View } from '../collect/look.ts';
import type { AnyLab } from '../engine/types.ts';
import { withFolders } from '../host/files.ts';
import { quoteValue } from '../setup/dotenv.ts';
import { escapeDollar } from '../setup/interpolate.ts';
import { isSecret } from '../setup/secrets.ts';
import { writeSize } from '../setup/sizes.ts';
import { dataFolder, type Ports, proxyNetwork, stacksFolder, usedPorts, usualValue } from './around.ts';

type Service = AppPlan['services'][number];

interface Around {
  view: View;
  ports: Ports;
  data: string | undefined;
  proxy: string | undefined;
}

export const safeName = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'app';

const defaults: Record<string, string> = { PUID: '1000', PGID: '1000', UID: '1000', GID: '1000', TZ: 'Etc/UTC' };

interface Written {
  env: Map<string, string>;
  volumes: Set<string>;
  warnings: string[];
}

function writeVariables({ variables = [] }: Service, { view }: Around, { env }: Written): Record<string, string> {
  return Object.fromEntries(
    variables.map(({ name, value, secret }) => {
      const given = value ?? usualValue(view, name) ?? defaults[name] ?? '';
      if (secret === undefined && !isSecret(name, given)) return [name, escapeDollar(given)];
      const key = env.has(name) && env.get(name) !== given ? `${name}_${env.size}` : name;
      env.set(key, given);
      return [name, `\${${key}}`];
    }),
  );
}

function writePorts({ ports = [] }: Service, app: AppPlan, { ports: used }: Around, { warnings }: Written): string[] {
  const open = ports.filter(({ inner }) => !inner);
  return open.map(({ inside, outside, protocol = 'tcp' }) => {
    const wanted = outside ?? inside;
    const owner = used.owner(wanted, protocol);
    const free = used.take(wanted, protocol, app.name, outside !== undefined && !owner);
    if (owner && outside !== undefined)
      warnings.push(`Port ${wanted} is used by ${owner}, so ${app.name} gets port ${free}`);
    return `${free}:${inside}${protocol === 'udp' ? '/udp' : ''}`;
  });
}

function writeVolumes(service: Service, app: AppPlan, { data }: Around, { volumes }: Written): string[] {
  return (service.volumes ?? []).map(({ name, path, host, readOnly }) => {
    if (host) return `${host}:${path}${readOnly ? ':ro' : ''}`;
    if (data) return `${data}/${safeName(app.id)}/${safeName(name)}:${path}`;
    volumes.add(safeName(name));
    return `${safeName(name)}:${path}`;
  });
}

const filled = (value: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(value).filter(
      ([, one]) => one !== undefined && !(typeof one === 'object' && one !== null && Object.keys(one).length === 0),
    ),
  );

export function writeCompose(
  app: AppPlan,
  around: Around,
): { value: Record<string, unknown>; env: string; warnings: string[] } {
  const written: Written = { env: new Map(), volumes: new Set(), warnings: [] };
  const healthy = new Set(app.services.filter(({ health }) => health?.command).map(({ name }) => name));
  const services = app.services.map((service) => {
    const onHost = service.network === 'host';
    const web = !onHost && around.proxy !== undefined && (service.ports ?? []).some((port) => port.web);
    return [
      service.name,
      filled({
        image: service.image,
        container_name:
          app.services.length === 1
            ? safeName(app.id)
            : `${safeName(app.id)}-${safeName(service.name)}`.replace(/^(.+)-\1$/, '$1'),
        restart: 'unless-stopped',
        user: service.user,
        command: service.command?.map(escapeDollar),
        environment: writeVariables(service, around, written),
        network_mode: service.network,
        cap_add: service.capabilities,
        shm_size: service.sharedMemory ? writeSize(service.sharedMemory) : undefined,
        ports: onHost ? [] : writePorts(service, app, around, written),
        volumes: writeVolumes(service, app, around, written),
        devices: service.devices?.map((path) => (path.includes(':') ? path : `${path}:${path}`)),
        depends_on: service.needs?.length
          ? Object.fromEntries(
              service.needs.map((name) => [
                name,
                { condition: healthy.has(name) ? 'service_healthy' : 'service_started' },
              ]),
            )
          : undefined,
        healthcheck: service.health?.command
          ? { test: ['CMD-SHELL', escapeDollar(service.health.command)], interval: '15s', timeout: '5s', retries: 8 }
          : undefined,
        mem_limit: service.memory ? writeSize(service.memory) : undefined,
        networks: web ? ['default', around.proxy!] : undefined,
      }),
    ] as const;
  });
  const names = services.map(([, service]) => service.container_name as string);
  const taken = names.find((name) => around.view.units.some((unit) => unit.name === name));
  if (taken) for (const [, service] of services) delete service.container_name;
  const usesProxy = services.some(([, { networks }]) => networks !== undefined);
  const value = filled({
    services: Object.fromEntries(services),
    volumes: Object.fromEntries([...written.volumes].map((name) => [name, null])),
    networks: usesProxy ? { [around.proxy!]: { external: true } } : undefined,
  });
  return {
    value,
    env: [...written.env].map(([name, text]) => `${name}=${quoteValue(text)}\n`).join(''),
    warnings: written.warnings,
  };
}

async function freeFolder(lab: AnyLab, view: View, app: AppPlan): Promise<string> {
  const folder = `${stacksFolder(view)}/${safeName(app.id)}`;
  const top = `/${folder.split('/')[1]}`;
  return withFolders(lab, [{ from: top }], async (archive) => {
    for (let number = 1; ; number++) {
      const name = number === 1 ? folder : `${folder}-${number}`;
      if (!(await archive.stat(name))) return name;
    }
  });
}

export async function planInstall(
  lab: AnyLab,
  { app }: { app: AppPlan },
): Promise<{ files: Change[]; warnings: string[] }> {
  const view = await look(lab);
  const [folder, ports, proxy] = await Promise.all([
    freeFolder(lab, view, app),
    usedPorts(lab, view.units),
    proxyNetwork(lab, view),
  ]);
  const { value, env, warnings } = writeCompose(app, { view, ports, data: dataFolder(view), proxy });
  const text = await lab.yaml.write(value);
  return {
    files: [
      { path: `${folder}/compose.yaml`, before: '', after: text.replace(/^(\s+[\w-]+:) null$/gm, '$1') },
      ...(env ? [{ path: `${folder}/.env`, before: '', after: env }] : []),
    ],
    warnings,
  };
}
