import { isIPv4 } from 'node:net';
import type { Around } from '../around.ts';

const inner = [
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^10\.(42|43|88|244)\./,
  /^169\.254\./,
  /^127\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
];
const isPrivate = (ip: string) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
const isMesh = (ip: string) => /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip);
const MOST_NETS = 2;

export const isNear = (ip: string) => isIPv4(ip) && (isPrivate(ip) || isMesh(ip));
export const isHomeIp = (ip: string) => isNear(ip) && (isMesh(ip) || !inner.some((range) => range.test(ip)));

export const netOf = (ip: string) => ip.split('.').slice(0, 3).join('.');

export function findNets({ nets, container }: Around, machineIps: string[]): string[] {
  const own = nets.map(({ address }) => address).filter((ip) => !container || !inner.some((range) => range.test(ip)));
  const all = [...machineIps.filter((ip) => !inner.some((range) => range.test(ip))), ...own].filter(
    (ip) => isIPv4(ip) && isPrivate(ip),
  );
  return [...new Set(all.map(netOf))].slice(0, MOST_NETS);
}
export const hostsOf = (net: string, without: Set<string>): string[] =>
  Array.from({ length: 254 }, (_, index) => `${net}.${index + 1}`).filter((ip) => !without.has(ip));
