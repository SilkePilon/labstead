import { isDenied } from './errors.ts';
import type { AnyLab } from './types.ts';

export interface Rights {
  containers: boolean;
  info: boolean;
  images: boolean;
  volumes: boolean;
  networks: boolean;
  events: boolean;
  start: boolean;
  stop: boolean;
  restart: boolean;
  create: boolean;
  remove: boolean;
  exec: boolean;
  files: boolean;
}

const nobody = 'labstead-does-not-exist';
const probes: Record<keyof Rights, [path: string, method: string, json?: object]> = {
  containers: ['/containers/json?limit=1', 'GET'],
  info: ['/info', 'GET'],
  images: [`/images/${nobody}/json`, 'GET'],
  volumes: [`/volumes/${nobody}`, 'GET'],
  networks: [`/networks/${nobody}`, 'GET'],
  events: ['/events?since=1&until=2', 'GET'],
  start: [`/containers/${nobody}/start`, 'POST'],
  stop: [`/containers/${nobody}/stop`, 'POST'],
  restart: [`/containers/${nobody}/restart`, 'POST'],
  create: ['/containers/create', 'POST', {}],
  remove: [`/containers/${nobody}`, 'DELETE'],
  exec: [`/containers/${nobody}/exec`, 'POST', { Cmd: ['true'] }],
  files: [`/containers/${nobody}/archive?path=/`, 'GET'],
};

const expected = [400, 404, 406, 409, 500];
let known: { at: number; rights: Rights } | undefined;

async function allows(lab: AnyLab, [path, method, json]: [string, string, object?]): Promise<boolean> {
  try {
    await lab.get(path, { method, ok: expected, timeout: '10s', ...(json ? { json } : {}) });
    return true;
  } catch (error) {
    if (isDenied(error)) return false;
    throw error;
  }
}

export async function readRights(lab: AnyLab): Promise<Rights> {
  if (known && Date.now() - known.at < 600_000) return known.rights;
  const names = Object.keys(probes) as (keyof Rights)[];
  const allowed = await Promise.all(names.map((name) => allows(lab, probes[name])));
  const rights = Object.fromEntries(names.map((name, index) => [name, allowed[index]])) as unknown as Rights;
  known = { at: Date.now(), rights };
  return rights;
}

const canHelp = ({ create, start, remove, files }: Rights) => create && start && remove && files;

const needs: [string, (rights: Rights) => boolean][] = [
  ['start', ({ start }) => start],
  ['stop', ({ stop }) => stop],
  ['restart', ({ restart }) => restart],
  ['remove', ({ remove }) => remove],
  ['terminal', ({ exec }) => exec],
  ['files', ({ files }) => files],
  ['run', canHelp],
  ['setup', canHelp],
  ['install', canHelp],
  ['updates', canHelp],
];

export const refused = (rights: Rights) => needs.filter(([, has]) => !has(rights)).map(([name]) => name);

export const only = (rights: Rights, names: string[]) => {
  const list = refused(rights).filter((name) => names.includes(name));
  return list.length > 0 ? { cannot: list } : {};
};
