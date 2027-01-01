import { expect, test } from 'vitest';
import { deviceType, futureOf, momentOf, splitRoutes, systemName, waitingRoutes } from '../device.ts';

test.each([
  ['sams-iphone', undefined, 'phone'],
  ['macbook-air', 'macOS', 'laptop'],
  ['anything', 'windows', 'desktop'],
  ['living-room-tv', 'android', 'tv'],
  ['nas', 'linux', 'nas'],
  ['nasa-photos', 'linux', 'server'],
  ['raspberrypi', 'linux', 'server'],
  ['ipad', 'iOS', 'tablet'],
  ['unknown', undefined, undefined],
])('%s with %s is %s', (name, os, type) => {
  expect(deviceType(name, os)).toBe(type);
});

test('reads systems, dates and routes', () => {
  expect([systemName('linux'), systemName('macOS'), systemName('Plan 9'), systemName('')]).toEqual([
    'Linux',
    'macOS',
    'Plan 9',
    undefined,
  ]);
  expect(momentOf('0001-01-01T00:00:00Z')).toBeUndefined();
  expect(futureOf(Date.now() - 1000)).toBeUndefined();
  expect(splitRoutes(['0.0.0.0/0', '::/0', '192.0.2.0/24'])).toEqual({ exitNode: true, routes: ['192.0.2.0/24'] });
  expect(splitRoutes([])).toEqual({ exitNode: undefined, routes: undefined });
});

test('remembers since when routes wait', () => {
  const own = { id: '1', name: 'nas' };
  const [first] = waitingRoutes(own, ['192.0.2.0/24'], []);
  expect(waitingRoutes(own, ['192.0.2.0/24'], [])[0]!.since).toBe(first!.since);
  expect(waitingRoutes(own, ['192.0.2.0/24'], ['192.0.2.0/24'])).toEqual([]);
});
