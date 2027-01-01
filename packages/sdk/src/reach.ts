import type { Reach } from './plugin.ts';

export interface Way {
  host: string;
  entries?: readonly string[];
  tunnelled?: boolean;
}

const homeAddress = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|f[cd][\da-f]{2}:|fe[89ab][\da-f]:)/i;
const tailnetAddress = /^(100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|fd7a:115c:a1e0:)/i;
const nowhere =
  /^(0\.|127\.|192\.0\.2\.|198\.51\.100\.|203\.0\.113\.|(22[4-9]|2[3-5]\d)\.|::1?$|2001:0?db8:|ff[\da-f]{2}:)/i;
const homeName =
  /(^|\.)(local|localhost|localdomain|lan|home|home\.arpa|internal|intranet|private|corp|test|example|invalid)$/i;
const tailnetName = /\.ts\.net$/i;

const bare = (host: string) =>
  host
    .replace(/^\[([^\]]+)\](:\d+)?$/, '$1')
    .replace(/^([^:]+):\d+$/, '$1')
    .replace(/^::ffff:(?=\d+\.)/i, '')
    .replace(/\.$/, '');

export const isIp = (host: string): boolean => /^\d+(\.\d+){3}$/.test(host) || /^[\da-f]*:[\da-f:.]*$/i.test(host);
export const isTailnetName = (host: string): boolean => tailnetName.test(bare(host));

export function reachOfAddress(address: string): Reach | undefined {
  const plain = bare(address);
  if (!isIp(plain) || nowhere.test(plain)) return undefined;
  if (tailnetAddress.test(plain)) return 'private';
  return homeAddress.test(plain) ? 'local' : 'public';
}
export const isPublicAddress = (host: string): boolean => reachOfAddress(host) === 'public';

export function reachOf({ host, entries = [], tunnelled = false }: Way): Reach | undefined {
  const name = bare(host);
  if (tunnelled) return 'public';
  if (isIp(name)) return reachOfAddress(name);
  if (isTailnetName(name) || entries.some(isTailnetName)) return 'private';
  if (homeName.test(name) || (name !== '' && !/[.*]/.test(name))) return 'local';
  return entries.some(isPublicAddress) ? 'public' : undefined;
}
