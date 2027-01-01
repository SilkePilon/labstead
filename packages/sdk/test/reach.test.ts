import { expect, test } from 'vitest';
import { isPublicAddress, reachOf, reachOfAddress } from '../src/index.ts';

test.each([
  ['a real name without any proof', { host: 'photos.example.com' }, undefined],
  [
    'a real name with a private entry',
    { host: 'photos.example.com', entries: ['192.168.1.10', '0.0.0.0', '::'] },
    undefined,
  ],
  ['a real name with a public entry', { host: 'photos.example.com', entries: ['8.8.4.4'] }, 'public'],
  ['a real name behind a tunnel', { host: 'photos.example.com', tunnelled: true }, 'public'],
  ['a wildcard without proof', { host: '*.example.com' }, undefined],
  ['a name that only exists at home', { host: 'photos.home.arpa' }, 'local'],
  ['a name that only exists at home, with a public entry', { host: 'photos.lan', entries: ['8.8.4.4'] }, 'local'],
  ['a name without a domain', { host: 'nas:8080' }, 'local'],
  ['a tailnet name', { host: 'photos.tail1234.ts.net' }, 'private'],
  ['a private address', { host: '192.168.1.10:8080' }, 'local'],
  ['a tailnet address', { host: '100.101.102.103' }, 'private'],
  ['a public address', { host: '8.8.4.4:443' }, 'public'],
] as const)('%s', (_, way, reach) => {
  expect(reachOf(way)).toBe(reach);
});

test('knows addresses', () => {
  expect(['10.0.0.1', 'fd00::1', 'fe80::1', '::ffff:192.168.1.1'].map(reachOfAddress)).toEqual(Array(4).fill('local'));
  expect(['100.64.0.1', 'fd7a:115c:a1e0::1'].map(reachOfAddress)).toEqual(['private', 'private']);
  expect(['2a00:1450::1', '[2a00:1450::1]:443', '172.32.0.1', '100.128.0.1'].every(isPublicAddress)).toBe(true);
  expect(['127.0.0.1', '::1', '0.0.0.0', '192.0.2.1', 'photos.example.com', ''].map(reachOfAddress)).toEqual(
    Array(6).fill(undefined),
  );
});
