import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, scryptSync } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import type { Secrets } from '../core.ts';
import { messageOf, StartFault } from '../problem.ts';
import { product } from '../product.ts';

export interface OwnSecrets extends Secrets {
  id: string;
  derive(purpose: string): string;
}
export class WrongKey extends Error {
  constructor() {
    super('This value was encrypted with another key. Enter it again, or put back the old key');
    this.name = 'WrongKey';
  }
}

const readKey = (folder: string, secret: string | null): Buffer => {
  if (secret) return scryptSync(secret, `${product.id} secret`, 32);
  const path = join(folder, 'secret.key');
  try {
    if (existsSync(path)) {
      const key = Buffer.from(readFileSync(path, 'utf8').trim(), 'base64url');
      if (key.length !== 32) throw new Error('the file is damaged');
      return key;
    }
    const key = randomBytes(32);
    const file = openSync(path, 'wx', 0o600);
    writeSync(file, `${key.toString('base64url')}\n`);
    fsyncSync(file);
    closeSync(file);
    return key;
  } catch (error) {
    throw new StartFault(`The key file ${path} can not be used: ${messageOf(error)}`);
  }
};

export const createSecrets = (folder: string, secret: string | null): OwnSecrets => {
  const main = readKey(folder, secret);
  const derived = (purpose: string) =>
    Buffer.from(hkdfSync('sha256', main, Buffer.alloc(0), `${product.id} ${purpose}`, 32));
  const key = derived('seal');
  const id = createHmac('sha256', key).update('id').digest('base64url').slice(0, 8);
  return {
    id,
    derive: (purpose) => derived(purpose).toString('base64url'),
    seal(text) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 });
      cipher.setAAD(Buffer.from(`v1.${id}`));
      const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]);
      return ['v1', id, nonce.toString('base64url'), body.toString('base64url')].join('.');
    },
    open(sealed) {
      const [version, from, nonce, body] = sealed.split('.');
      if (version !== 'v1' || !from || !nonce || !body)
        throw new Error('This is not an encrypted value of a known version');
      if (from !== id) throw new WrongKey();
      const bytes = Buffer.from(body, 'base64url');
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(nonce, 'base64url'), { authTagLength: 16 });
      decipher.setAAD(Buffer.from(`v1.${id}`));
      decipher.setAuthTag(bytes.subarray(-16));
      try {
        return Buffer.concat([decipher.update(bytes.subarray(0, -16)), decipher.final()]).toString('utf8');
      } catch {
        throw new Error('This encrypted value was changed or is damaged');
      }
    },
  };
};
