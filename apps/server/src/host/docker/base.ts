import { existsSync } from 'node:fs';
import { HostError } from '@labstead/sdk/runtime';
import type { Base } from '../http/base.ts';
import { readAddress, showPlace } from '../net/addresses.ts';
import { dialSocket } from '../net/dial.ts';
import type { SshLine } from '../ssh/line.ts';
import type { Link } from '../types.ts';
import { remoteDocker } from './remote.ts';

const user = process.env.XDG_RUNTIME_DIR;
export const usualSockets = [
  '/var/run/docker.sock',
  '/run/podman/podman.sock',
  ...(user ? [`${user}/docker.sock`, `${user}/podman/podman.sock`] : []),
];

const virtual = () => new URL('http://docker');

function findAddress(given: string | undefined): string {
  const wanted = given?.trim() || process.env.DOCKER_HOST;
  if (wanted) return wanted.startsWith('/') ? `unix://${wanted}` : wanted;
  const found = usualSockets.find((path) => existsSync(path));
  if (!found) throw new HostError('missing', 'There is no Docker socket here');
  return `unix://${found}`;
}

export function dockerBase({ address, fields }: Link, ssh: () => SshLine): Base {
  const text = findAddress(address);
  if (text.startsWith('unix://')) {
    const path = text.slice('unix://'.length);
    return { url: virtual(), dial: (signal) => dialSocket(path, signal) };
  }
  const read = readAddress(text, 'tcp');
  if (!read?.host) throw new HostError('input', 'The address of Docker is not complete');
  if (read.scheme === 'ssh') {
    const path = read.path.length > 1 ? read.path : undefined;
    return { url: virtual(), dial: remoteDocker(ssh(), path) };
  }
  const { ca, cert, key } = fields;
  const plainPort = read.scheme === 'http' ? read.port : (read.port ?? (cert ? 2376 : 2375));
  const secure = read.scheme === 'https' || Boolean(ca || cert) || plainPort === 2376;
  return {
    url: new URL(`${secure ? 'https' : 'http'}://${showPlace(read.host, plainPort ?? 2375)}`),
    ...(secure ? { tls: { ...(ca ? { ca } : {}), ...(cert ? { cert } : {}), ...(key ? { key } : {}) } } : {}),
  };
}
