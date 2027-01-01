import { createHash, createHmac, pbkdf2 } from 'node:crypto';
import { promisify } from 'node:util';
import type { HashOptions } from '@labstead/sdk';
import { HostError } from '@labstead/sdk/runtime';
import type { Vault } from './secrets/vault.ts';

const sizes: Record<string, number> = { md5: 16, sha1: 20, sha256: 32, sha512: 64 };
const MOST_ROUNDS = 1_000_000;
const derive = promisify(pbkdf2);

const filled = (vault: Vault, value: string | Uint8Array) => (typeof value === 'string' ? vault.fill(value) : value);

export async function hash(
  vault: Vault,
  kind: string,
  text: string | Uint8Array,
  { key, as = 'hex', salt, rounds }: HashOptions,
): Promise<string> {
  const size = Object.hasOwn(sizes, kind) ? sizes[kind] : undefined;
  if (size === undefined) throw new HostError('input', `${kind} is not a kind of hash`);
  const form = as === 'base64' ? 'base64' : 'hex';
  if (rounds !== undefined) {
    if (!Number.isInteger(rounds) || rounds < 1 || rounds > MOST_ROUNDS)
      throw new HostError('input', `${rounds} is not a number of rounds`);
    return (await derive(filled(vault, text), salt ?? '', rounds, size, kind)).toString(form);
  }
  const work = key === undefined ? createHash(kind) : createHmac(kind, filled(vault, key));
  return work.update(filled(vault, text)).digest(form);
}
