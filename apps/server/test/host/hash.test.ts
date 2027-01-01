import { markSecret } from '@labstead/sdk/runtime';
import { expect, it } from 'vitest';
import { hash } from '../../src/host/hash.ts';
import { Vault } from '../../src/host/secrets/vault.ts';

const vault = new Vault({ fields: { password: 'pencil' }, secrets: ['password'] });
const mark = markSecret('password');
const bytes = (text: string) => new Uint8Array(Buffer.from(text, 'base64'));

it('hashes text and bytes, with and without a key', async () => {
  const plain = await hash(vault, 'sha256', 'pencil', {});
  expect(await hash(vault, 'sha256', mark, {})).toBe(plain);
  expect(await hash(vault, 'sha256', new TextEncoder().encode('pencil'), {})).toBe(plain);
  expect(await hash(vault, 'md5', 'a', { key: new Uint8Array([255, 0]), as: 'base64' })).toHaveLength(24);
});

it('derives a key from a password in rounds', async () => {
  const salt = bytes('W22ZaJ0SNY7soEsUEjb6gQ==');
  expect(await hash(vault, 'sha256', mark, { salt, rounds: 4096, as: 'base64' })).toBe(
    'xKSVEDI6tPlSysH6mUQZOeeOp01r6B3fcJbodRPcYV0=',
  );
  await expect(hash(vault, 'sha256', mark, { salt, rounds: 2_000_000 })).rejects.toThrow('not a number of rounds');
  await expect(hash(vault, 'sha256', mark, { salt, rounds: 0 })).rejects.toThrow('not a number of rounds');
});

it('refuses other kinds and secrets that do not exist', async () => {
  await expect(hash(vault, 'crc32', 'a', {})).rejects.toThrow('not a kind of hash');
  await expect(hash(vault, 'constructor', 'a', {})).rejects.toThrow('not a kind of hash');
  await expect(hash(vault, 'sha1', markSecret('other'), {})).rejects.toThrow('no secret field');
});
