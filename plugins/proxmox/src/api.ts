import { HostError, HttpError, type Query } from '@labstead/sdk';
import type { ProxmoxLab } from './options.ts';

const BASE = '/api2/json';
const FORM = { 'content-type': 'application/x-www-form-urlencoded' };

export type Params = Record<string, string | number | boolean | string[] | undefined>;

function messageOf(error: HttpError): string {
  try {
    const { message, errors } = JSON.parse(error.text) as { message?: string; errors?: Record<string, string> };
    const details = Object.entries(errors ?? {}).map(([name, text]) => `${name}: ${text.trim()}`);
    return [message?.trim(), ...details].filter(Boolean).join(' ');
  } catch {
    return '';
  }
}

function explain(error: unknown): unknown {
  if (!(error instanceof HttpError)) return error;
  const message = messageOf(error);
  const [, path, rights] = /Permission check failed \((.+?), (.+?)\)/.exec(message) ?? [];
  if (rights) return new HostError('denied', `The API token lacks ${rights.replaceAll('|', ' or ')} on ${path}`);
  if (error.status === 401) return new HostError('login', 'Proxmox VE does not accept this API token');
  if (error.status === 595 || error.status === 596) return new HostError('connect', 'The node does not answer');
  return message === '' ? error : new HttpError(error.status, message, error.text);
}

async function open<T>(request: Promise<{ data: T }>): Promise<T> {
  try {
    return (await request).data;
  } catch (error) {
    throw explain(error);
  }
}

export const read = <T>(lab: ProxmoxLab, path: string, query: Query = {}, timeout = '20s'): Promise<T> =>
  open(lab.get<{ data: T }>(`${BASE}${path}`, { query, timeout }));

function encode(params: Params): string {
  const body = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (value === undefined) continue;
    for (const one of Array.isArray(value) ? value : [value])
      body.append(name, typeof one === 'boolean' ? String(Number(one)) : String(one));
  }
  return body.toString();
}

export const write = <T = string>(
  lab: ProxmoxLab,
  method: 'POST' | 'PUT',
  path: string,
  params: Params = {},
): Promise<T> =>
  open(
    method === 'POST'
      ? lab.post<{ data: T }>(`${BASE}${path}`, undefined, { body: encode(params), headers: FORM, timeout: '60s' })
      : lab.put<{ data: T }>(`${BASE}${path}`, undefined, { body: encode(params), headers: FORM, timeout: '60s' }),
  );

export const isDenied = (error: unknown) => error instanceof HostError && error.code === 'denied';

export async function readIfAllowed<T>(
  lab: ProxmoxLab,
  path: string,
  query?: Query,
  timeout?: string,
): Promise<T | undefined> {
  try {
    return await read<T>(lab, path, query, timeout);
  } catch (error) {
    if (!isDenied(error)) lab.log(path, error instanceof Error ? error.message : error);
    lab.signal.throwIfAborted();
    return undefined;
  }
}

export const socketPath = (path: string, query: Record<string, string>) =>
  `${BASE}${path}?${new URLSearchParams(query)}`;
