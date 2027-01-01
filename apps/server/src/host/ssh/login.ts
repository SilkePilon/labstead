import { HostError } from '@labstead/sdk/runtime';
import { type Address, readAddress } from '../net/addresses.ts';
import type { Link } from '../types.ts';

export interface Stop {
  host: string;
  port: number;
  user: string;
}
export interface Login extends Stop {
  password?: string;
  key?: string;
  passphrase?: string;
  rootPassword?: string;
  jumps: Stop[];
}

const needed = (message: string) => new HostError('input', message);

const stopOf = (read: Address, user: string): Stop => ({
  host: read.host,
  port: read.port ?? 22,
  user: read.user || user,
});

const readKey = (text: string) => `${text.replaceAll('\r\n', '\n').trim()}\n`;

function readAt(link: Link): Address {
  const { fields, address, via } = link;
  const own = fields.sshAddress?.trim();
  const read = readAddress(own || address || '', 'ssh');
  if (!read?.host) throw needed('There is no address for SSH');
  return own || via === 'ssh' || read.scheme === 'ssh' ? read : { ...read, port: 22, user: '', password: '' };
}

export function readLogin(link: Link): Login {
  const { fields, via } = link;
  const read = readAt(link);
  const inAddress = via === 'http' && !fields.sshAddress && read.scheme === 'ssh';
  const direct = via === 'ssh' || via === 'docker' || inAddress;
  const pick = (name: string, plain: string) => fields[name] || (direct ? fields[plain] : undefined) || undefined;
  const given = pick('sshKey', direct && via === 'docker' ? 'sshKey' : 'key');
  const isPassword = inAddress && given !== undefined && !/PRIVATE KEY/.test(given);
  const key = isPassword ? undefined : given;
  const password = pick('sshPassword', 'password') ?? (isPassword ? given : read.password || undefined);
  if (!password && !key) throw needed('SSH needs a password or a key');
  const user = pick('sshUser', 'user') ?? (inAddress ? 'git' : 'root');
  const stop = stopOf(read, user);
  const passphrase = pick('sshPassphrase', 'passphrase');
  const rootPassword = pick('sshRootPassword', 'rootPassword') ?? password;
  const jumps = (pick('sshJump', 'jump') ?? '').split(/[\s,]+/).filter(Boolean);
  return {
    ...stop,
    ...(password ? { password } : {}),
    ...(key ? { key: readKey(key) } : {}),
    ...(passphrase ? { passphrase } : {}),
    ...(rootPassword ? { rootPassword } : {}),
    jumps: jumps.map((text) => {
      const jump = readAddress(text, 'ssh');
      if (!jump?.host) throw needed('The address of the jump host is not complete');
      return stopOf(jump, stop.user);
    }),
  };
}
