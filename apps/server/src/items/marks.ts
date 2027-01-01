import type { Json } from '@labstead/sdk';
import { isInner, isLoop, parsePlace, placeKey } from './address.ts';
import type { Draft } from './clean.ts';
import type { Shape } from './kinds.ts';

export interface Mark {
  field: string;
  sure: boolean;
  moves: boolean;
  values: string[];
}

const fillers = new Set([
  'none',
  'unknown',
  'notspecified',
  'notapplicable',
  'notpresent',
  'defaultstring',
  'systemserialnumber',
  'tobefilledbyoem',
  '03000200040005000006000700080009',
  '0123456789',
]);
const usualNames = new Set([
  'raspberrypi',
  'debian',
  'ubuntu',
  'fedora',
  'archlinux',
  'alpine',
  'dietpi',
  'armbian',
  'nixos',
  'centos',
  'pve',
  'proxmox',
  'truenas',
  'tower',
  'openwrt',
  'synology',
  'diskstation',
  'homeassistant',
  'server',
  'homeserver',
  'docker',
  'nas',
  'android',
  'iphone',
  'ipad',
]);
const homeSuffix = /\.(local|lan|home|localdomain|internal|home\.arpa|fritz\.box|[a-z0-9-]+\.ts\.net)$/;

export const isUsualName = (value: string) => usualNames.has(value);

const plainCode = (value: string) => value.toLowerCase().replace(/[\s:._-]/g, '');
const code = (value: string) => {
  const plain = plainCode(value);
  return plain.length < 4 || /^(0+|f+)$/.test(plain) || fillers.has(plain) ? undefined : plain;
};
const mac = (value: string) => {
  const plain = plainCode(value);
  return plain.length !== 12 || /^(0+|f+)$/.test(plain) || plain.startsWith('0242') ? undefined : plain;
};
export const hostname = (value: string) => {
  const plain = value.trim().toLowerCase().replace(/\.$/, '').replace(homeSuffix, '');
  return plain === '' || isLoop(plain) ? undefined : plain;
};
const webHost = (value: string) => {
  const host = parsePlace(value)?.host;
  return host && !isInner(host) ? host : undefined;
};
const place = (value: string) => {
  const found = parsePlace(value);
  return found && !isInner(found.host) ? placeKey(found) : undefined;
};

const readers: Record<string, (value: string) => string | undefined> = {
  macs: mac,
  hostnames: hostname,
  hosts: webHost,
};

const textsOf = (value: Json | undefined) =>
  (Array.isArray(value) ? value : [value]).filter((entry): entry is string => typeof entry === 'string');

export function marksOf(draft: Draft, shape: Shape): Mark[] {
  const marks: Mark[] = [];
  const add = (field: string, sure: boolean) => {
    const moves = shape.places.includes(field);
    const read = moves ? place : (readers[field] ?? code);
    const values = [...new Set(textsOf(draft[field]).map(read))].filter((value) => value !== undefined).sort();
    if (values.length > 0) marks.push({ field, sure, moves, values });
  };
  const addWhole = (field: string) => {
    const [value = ''] = textsOf(draft[field]);
    const host = parsePlace(value)?.host;
    if (!value || (host && isInner(host))) return;
    const more = shape.together.map((name) => (textsOf(draft[name])[0] ?? '').replace(/\/+$/, ''));
    marks.push({ field, sure: true, moves: false, values: [[value.toLowerCase(), ...more].join('')] });
  };
  for (const field of shape.sure) shape.together.length > 0 ? addWhole(field) : add(field, true);
  for (const field of shape.likely) add(field, false);
  return marks;
}

export const markKeys = (marks: Mark[]) =>
  marks.flatMap(({ field, values }) => values.map((value) => `${field}=${value}`));
