import { HostError } from '@labstead/sdk/runtime';
import { readAddress, showPlace } from '../net/addresses.ts';
import type { Link } from '../types.ts';
import type { Base } from './base.ts';

const secureSchemes = ['https', 'wss'];

export function webBase({ address }: Link): Base {
  if (!address) throw new HostError('input', 'This connection has no address');
  const read = readAddress(address, 'http');
  if (!read?.host) throw new HostError('input', 'The address is not complete');
  const scheme = secureSchemes.includes(read.scheme) ? 'https' : 'http';
  const text = `${scheme}://${showPlace(read.host, read.port ?? (scheme === 'https' ? 443 : 80))}${encodeURI(read.path)}`;
  if (!URL.canParse(text)) throw new HostError('input', 'The address is not complete');
  const login = Buffer.from(`${read.user}:${read.password}`).toString('base64');
  return {
    url: new URL(text),
    ...(read.user ? { headers: async () => ({ authorization: `Basic ${login}` }) } : {}),
  };
}
