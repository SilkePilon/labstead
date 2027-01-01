import type { PluginEntry } from '@labstead/protocol';
import { HostError } from '@labstead/sdk/runtime';
import { expect, test } from 'vitest';
import { aboutKey } from '../../src/plugins/fields.ts';

const entry = (fields: object) => ({ connect: { fields } }) as unknown as PluginEntry;
const one = entry({ key: { type: 'secret', label: 'API key' }, address: { type: 'address', label: 'Address' } });
const two = entry({ user: { type: 'secret', label: 'User' }, key: { type: 'secret', label: 'Password' } });
const textOf = (error: unknown) => (error as Error).message;

test('a refused key is named like its field', () => {
  const fault = new HostError('login', 'api.example.com: invalid x-api-key');
  expect(textOf(aboutKey(fault, one, { fields: {}, secrets: { key: 'a' } }))).toBe('Wrong API key');
  const token = entry({ token: { type: 'secret', label: 'Access token' } });
  expect(textOf(aboutKey(fault, token, { fields: {}, secrets: { token: 'a' } }))).toBe('Wrong access token');
  expect(textOf(aboutKey(fault, two, { fields: {}, secrets: { user: 'a', key: 'b' } }))).toBe('Wrong key or password');
});
test('what helps is kept', () => {
  const expired = new HostError('login', 'api.example.com: this key has expired');
  expect(aboutKey(expired, one, { fields: {}, secrets: { key: 'a' } })).toBe(expired);
  const other = new HostError('name', 'nas: name not found');
  expect(aboutKey(other, one, { fields: {}, secrets: { key: 'a' } })).toBe(other);
});
