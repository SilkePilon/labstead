import { address, HostError, type LabOf, secret, text } from '@labstead/sdk';

export const fields = {
  address: address({ optional: false, label: 'Address', example: 'http://192.0.2.10:8080' }),
  user: text({ optional: true, label: 'User' }),
  password: secret({ optional: true, label: 'Password' }),
};
export type TraefikLab = LabOf<typeof fields, Record<never, never>>;

export interface Router {
  rule?: string;
  service?: string;
  entryPoints?: string[];
  middlewares?: string[];
  tls?: object;
  status?: string;
  using?: string[];
}
export interface Service {
  loadBalancer?: { servers?: { url?: string; address?: string }[] | null };
  serverStatus?: Record<string, string>;
}
export interface Middleware {
  basicAuth?: object;
  digestAuth?: object;
  forwardAuth?: { address?: string };
  chain?: { middlewares?: string[] };
  plugin?: Record<string, unknown>;
}
export interface Config {
  routers?: Record<string, Router>;
  services?: Record<string, Service>;
  middlewares?: Record<string, Middleware>;
  tcpRouters?: Record<string, Router>;
  tcpServices?: Record<string, Service>;
  udpRouters?: Record<string, Router>;
  udpServices?: Record<string, Service>;
}
export interface EntryPoint {
  name: string;
  address: string;
  http?: { middlewares?: string[]; tls?: object };
}
interface Version {
  Version?: string;
  startDate?: string;
}

export const pathOf = ({ config }: TraefikLab, path: string) =>
  /\/(dashboard|api)\/?$/.test(config.address) ? `${config.address.replace(/\/(dashboard|api)\/?$/, '')}${path}` : path;

export async function optional<T>(lab: TraefikLab, path: string): Promise<T | undefined> {
  const answer = await lab.get<T | string>(pathOf(lab, path)).catch((error: unknown) => {
    if (error instanceof HostError && (error.code === 'missing' || error.code === 'denied')) return undefined;
    throw error;
  });
  return answer && typeof answer === 'object' ? answer : undefined;
}

export async function readVersion(lab: TraefikLab): Promise<string> {
  const answer = await lab.get<Version | string>(pathOf(lab, '/api/version')).catch((error: unknown) => {
    if (error instanceof HostError && error.code === 'missing')
      throw new Error('The API of Traefik is not on at this address');
    throw error;
  });
  if (!answer || typeof answer === 'string' || !answer.Version)
    throw new Error('There is no Traefik API at this address');
  return answer.Version.replace(/^v/, '');
}
