import { isIP } from 'node:net';

export interface Place {
  host: string;
  port?: number;
}

const ports: Record<string, number> = { http: 80, ws: 80, https: 443, wss: 443, mqtt: 1883, mqtts: 8883, ssh: 22 };
const pathLike = /^(unix|npipe|file):/i;

const portOf = (text: string | undefined) => {
  const port = Number(text);
  return text && Number.isInteger(port) && port > 0 && port < 65_536 ? port : undefined;
};

export function parsePlace(text: string): Place | undefined {
  const clean = text.trim();
  if (!clean || pathLike.test(clean) || clean.startsWith('/')) return undefined;
  const [, scheme, rest = ''] = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(.*)$/i.exec(clean) ?? [];
  const authority = rest.split(/[/?#]/, 1)[0]!.split('@').pop()!;
  const fallback = scheme ? ports[scheme.toLowerCase()] : undefined;
  if (isIP(authority) === 6) return { host: authority.toLowerCase(), port: fallback };
  const [, six, name, port] = /^(?:\[([0-9a-f:.]+)\]|([^:[\]\s]+))(?::(\d+))?$/i.exec(authority) ?? [];
  const host = (six ?? name)?.toLowerCase().replace(/\.$/, '');
  if (!host) return undefined;
  const found = portOf(port) ?? fallback;
  return found === undefined ? { host } : { host, port: found };
}

const innerRanges = [
  /^172\.(1[7-9]|2\d|3[01])\./,
  /^10\.(42|43|88|244)\./,
  /^10\.(9[6-9]|10\d|11[01])\./,
  /^10\.0\.2\.15$/,
  /^192\.168\.122\.1$/,
  /^169\.254\./,
  /^fe80:/,
];

export const isLoop = (host: string) =>
  host === 'localhost' ||
  host === 'host.docker.internal' ||
  host === '::1' ||
  host === '::' ||
  /^(127\.|0\.)/.test(host);

export function isInner(host: string): boolean {
  if (isLoop(host)) return true;
  if (isIP(host)) return innerRanges.some((range) => range.test(host));
  return !host.includes('.') || /\.(svc|docker\.internal|cluster\.local)$|\.svc\./.test(host);
}

export const placeKey = ({ host, port }: Place) => (port === undefined ? host : `${host}:${port}`);
export const isAddress = (host: string) => isIP(host) !== 0;
