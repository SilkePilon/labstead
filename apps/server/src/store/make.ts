import type { AppPlan, Variable } from '@labstead/sdk';
import type { Around } from './around.ts';
import { mainOf } from './around.ts';
import {
  ADDRESS,
  askField,
  DATA,
  deviceField,
  folderField,
  GROUP,
  openField,
  PORT,
  secretField,
  USER,
  ZONE,
} from './fields.ts';
import { readSize, type ServiceFile, type StoreEntry, used } from './format.ts';
import { randomText } from './random.ts';
import type { Target } from './targets.ts';

type Service = AppPlan['services'][number];
export interface Made {
  plan: AppPlan;
  address: string;
  secrets: Record<string, string>;
  hidden: string[];
  render(text: string): string;
}

const pathOf = (one: string | { path: string }) => (typeof one === 'string' ? one : one.path);

export const createMaker = (around: Around) => {
  const addressOf = (entry: StoreEntry, { machine, publishes, connection }: Target, values: Record<string, string>) => {
    if (values[ADDRESS]) return values[ADDRESS].replace(/\/+$/, '');
    const { web, network } = mainOf(entry);
    if (!publishes) {
      const platform = around.parts(connection).find((one) => one.platform)?.platform;
      const habit = around.domain(platform);
      return habit ? `http${habit.secure ? 's' : ''}://${entry.id}.${habit.domain}` : `http://${entry.id}.local`;
    }
    const host = machine?.ips?.find((ip) => !ip.includes(':')) ?? machine?.hostnames?.[0] ?? 'localhost';
    return `http${entry.https ? 's' : ''}://${host}:${network === 'host' ? web : values[PORT]}`;
  };

  return (entry: StoreEntry, target: Target, values: Record<string, string>): Made => {
    const secrets = Object.fromEntries(
      Object.entries(entry.secrets).map(([id, shape]) => [id, values[secretField(id)] || randomText(shape)]),
    );
    const address = addressOf(entry, target, values);
    const words: Record<string, string> = {
      ...{ address, app: entry.id, host: URL.canParse(address) ? new URL(address).hostname : address },
      ...{ port: values[PORT] ?? '', zone: values[ZONE] ?? '', user: values[USER] ?? '', group: values[GROUP] ?? '' },
    };
    const render = (text: string) =>
      text.replace(/\{([a-z]+)(?:\.([a-z0-9-]+))?\}/g, (all, kind: string, name: string | undefined) =>
        kind === 'secret' ? secrets[name!]! : kind === 'ask' ? values[askField(name!)]! : (words[kind] ?? all),
      );
    const isHidden = (text: string) =>
      used(text).some(({ kind, name }) => kind === 'secret' || (kind === 'ask' && entry.ask[name!]?.type === 'secret'));

    const main = mainOf(entry);
    const variablesOf = ({ variables }: ServiceFile): Variable[] =>
      Object.entries(variables).flatMap(([name, given]) => {
        const text = String(given);
        const value = render(text);
        if (!value && text) return [];
        return [{ name, value, ...(isHidden(text) ? { secret: entry.id } : {}) }];
      });
    const portsOf = ({ web, open, inner }: ServiceFile, isMain: boolean): Service['ports'] => [
      ...(web === undefined ? [] : [{ inside: web, outside: Number(values[PORT] || web), web: isMain }]),
      ...Object.entries(open).flatMap(([id, { port, protocol, fixed }]) =>
        (protocol === 'both' ? (['tcp', 'udp'] as const) : [protocol]).map((one) => ({
          ...{ inside: port, outside: fixed ? port : Number(values[openField(id)] || port), protocol: one },
        })),
      ),
      ...inner.map((port) => ({ inside: port, inner: true })),
    ];
    const volumesOf = (service: ServiceFile, name: string): Service['volumes'] => [
      ...Object.entries(service.data).map(([id, one]) => {
        const folder = id === 'data' && service !== main ? name : id;
        return {
          ...{ name: folder, path: pathOf(one) },
          ...(typeof one === 'string' ? {} : { size: `${readSize(one.size) / 2 ** 30}Gi` }),
          ...(values[DATA] ? { host: `${values[DATA].replace(/\/+$/, '')}/${entry.id}/${folder}` } : {}),
        };
      }),
      ...Object.entries(service.folders).map(([id, one]) => ({
        ...{ name: id, path: pathOf(one), host: values[folderField(id)]! },
        ...(typeof one === 'string' ? {} : { readOnly: true }),
      })),
      ...(service.socket
        ? [{ name: 'socket', path: '/var/run/docker.sock', host: '/var/run/docker.sock', readOnly: true }]
        : []),
    ];
    const devicesOf = ({ devices }: ServiceFile) =>
      Object.entries(devices).flatMap(([id, inside]) => {
        const value = values[deviceField(id)];
        if (entry.devices[id]!.optional) return value === 'true' ? [entry.devices[id]!.path] : [];
        return [value === inside ? inside : `${value}:${inside}`];
      });

    const services = Object.entries(entry.services).map(([name, service]): Service => {
      const devices = devicesOf(service);
      const { health, needs, owner, user, command, capabilities, sharedMemory, network } = service;
      return {
        ...{ name: service === main ? entry.id : name, image: service.image! },
        ...{ ports: portsOf(service, service === main), volumes: volumesOf(service, name) },
        variables: variablesOf(service),
        ...(health ? { health: { ...health, ...(health.command ? { command: render(health.command) } : {}) } } : {}),
        ...(needs.length ? { needs } : {}),
        ...(devices.length ? { devices } : {}),
        ...(owner ? { owner } : {}),
        ...(user ? { user: render(user) } : {}),
        ...(command ? { command: command.map(render) } : {}),
        ...(capabilities ? { capabilities } : {}),
        ...(sharedMemory ? { sharedMemory: readSize(sharedMemory) } : {}),
        ...(network ? { network } : {}),
      };
    });
    const asked = Object.entries(entry.ask).flatMap(([id, { type }]) =>
      type === 'secret' ? [values[askField(id)]!] : [],
    );
    return {
      plan: { id: entry.id, name: entry.name, services },
      ...{ address, secrets, render, hidden: [...Object.values(secrets), ...asked].filter((text) => text.length > 3) },
    };
  };
};
