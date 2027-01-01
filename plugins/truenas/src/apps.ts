import type { app, Draft, machine } from '@labstead/sdk';
import type { NasLab } from './options.ts';
import type { Session } from './session.ts';
import type { App, AppStats, Vm } from './shapes.ts';

type AppItem = Draft<typeof app>;
type Machine = Draft<typeof machine>;

const MIB = 1024 ** 2;
const states: Record<App['state'], AppItem['state']> = {
  RUNNING: 'running',
  DEPLOYING: 'starting',
  STOPPING: 'starting',
  STOPPED: 'stopped',
  CRASHED: 'down',
};

let apps: AppItem[] = [];
let stats = new Map<string, AppStats>();

export const hostOf = (address: string) => /^[a-z]+:\/\/(\[[^\]]+\]|[^:/]+)/i.exec(address.trim())?.[1] ?? '';
const anywhere = /^(0\.0\.0\.0|\[?::\]?|)$/;

const withStats = (item: AppItem): AppItem => {
  const now = stats.get(item.id);
  return item.state === 'running' && now ? { ...item, cpu: now.cpu_usage / 100, memory: now.memory } : item;
};

export function appItem(one: App, host: string): AppItem {
  const { metadata, active_workloads: work } = one;
  const portal = Object.values(one.portals ?? {})[0];
  const places = work.used_ports
    .filter(({ protocol }) => protocol === 'tcp')
    .flatMap(({ host_ports: ports }) => ports)
    .map(({ host_ip: ip, host_port: port }) => `${anywhere.test(ip) ? host : ip}:${port}`);
  return {
    id: one.id,
    name: metadata.title && !one.custom_app ? metadata.title : one.name,
    state: states[one.state] ?? 'down',
    machine: 'system',
    machines: ['system'],
    platform: 'system',
    origin: 'compose',
    logo: one.custom_app ? undefined : metadata.name,
    about: one.custom_app ? undefined : metadata.description,
    version: one.custom_app ? undefined : (metadata.app_version ?? one.version),
    image: work.container_details[0]?.image.replace(/(@sha256:.*|:[^/:]+)$/, ''),
    link: portal?.replace(/\/\/(0\.0\.0\.0|\[::\])/, `//${host}`),
    addresses: [...new Set(places)],
    cannot: one.state === 'STOPPED' ? ['stop', 'restart', 'logs'] : ['start'],
  };
}

export async function readApps(lab: NasLab, session: Session): Promise<AppItem[]> {
  const found = await session.call<App[]>('app.query');
  apps = found.map((one) => appItem(one, hostOf(lab.config.address)));
  return apps.map(withStats);
}

export function takeStats(lab: NasLab, list: AppStats[]): void {
  stats = new Map(list.map((one) => [one.app_name, one]));
  lab.publish({ app: apps.map(withStats) });
}

const guestStates: Record<string, Machine['state']> = { RUNNING: 'online', STOPPED: 'stopped', SUSPENDED: 'stopped' };

export function vmItem(one: Vm): Machine {
  const state = guestStates[one.status.state] ?? 'offline';
  return {
    id: `vm/${one.id}`,
    name: one.name,
    state,
    type: 'virtual',
    host: 'system',
    notes: one.description || undefined,
    threads: one.vcpus * one.cores * one.threads,
    memorySize: one.memory * MIB,
    autostart: one.autostart,
    uuid: one.uuid ?? undefined,
    macs: one.devices.flatMap(({ attributes }) => (attributes.mac ? [attributes.mac.toLowerCase()] : [])),
    cannot: state === 'online' ? ['start'] : ['shutdown', 'reboot', 'powerOff'],
  };
}

export const readVms = async (session: Session): Promise<Machine[]> =>
  (await session.call<Vm[]>('vm.query')).map(vmItem);
