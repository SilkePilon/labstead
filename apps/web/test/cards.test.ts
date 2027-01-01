import type { Connection, Found, PluginEntry } from '@labstead/protocol';
import { expect, it } from 'vitest';
import { isSettled, isUnplaced, placeOf, type Target, withCards } from '../src/plugins/target';

const plugin = {
  id: 'films',
  name: 'Films',
  connect: { fields: { address: { type: 'address' }, key: { type: 'secret' } } },
} as unknown as PluginEntry;
const found = (id: string, address?: string) => ({ id, plugin: 'films', address, state: 'new' }) as unknown as Found;
const target = (key: string, more: Partial<Target> = {}): Target => ({ key, name: 'Films', plugin, ...more });
const keysOf = (...targets: Target[]) => withCards('films', targets).map(({ key }) => key);

it('keeps the card of an app while it is found and connected', () => {
  expect(keysOf(target('films@one'))).toEqual(['films']);
  expect(keysOf(target('films@one'), target('films@two'))).toEqual(['films', 'films@two']);
  expect(keysOf(target('films@two'))).toEqual(['films@two']);
  expect(keysOf(target('films@two'), target('films@three'))).toEqual(['films@two', 'films']);
  expect(keysOf(target('films@one'), target('films@three'))).toEqual(['films', 'films@three']);
});
it('knows when there is an address and when one has to be found', () => {
  const connection = { fields: { address: 'https://films.example.com/' }, filled: [] } as unknown as Connection;
  expect(placeOf(target('a', { found: found('a', 'http://192.0.2.1:8096') }))).toBe('192.0.2.1:8096');
  expect(placeOf(target('a', { found: found('a', 'http://192.0.2.1'), connection }))).toBe('films.example.com');
  expect(isUnplaced(target('a'))).toBe(true);
  expect(isUnplaced(target('a', { found: found('a', 'http://192.0.2.1') }))).toBe(false);
  expect(isUnplaced(target('a', { connection }))).toBe(false);
});
it('is settled when it is connected and holds no key', () => {
  const connection = { state: 'connected', filled: [], fields: {} } as unknown as Connection;
  expect(isSettled(target('a', { connection }))).toBe(true);
  expect(isSettled(target('a', { connection: { ...connection, filled: ['key'] } }))).toBe(false);
  expect(isSettled(target('a'))).toBe(false);
});
