import { expect, test } from 'vitest';
import { amountOf, writeBytes, writeCores } from '../src/api/quantity.ts';
import { everyOf, nextRun, offsetOf, readRule } from '../src/read/cron.ts';
import { allows, compareVersions, readVersion } from '../src/updates/versions.ts';

test.each([
  ['500m', 0.5],
  ['2', 2],
  ['128Mi', 128 * 2 ** 20],
  ['1.5Gi', 1.5 * 2 ** 30],
  ['1e3', 1000],
  ['12E', 12e18],
  ['250000n', 0.00025],
  ['lots', undefined],
])('reads %s', (text, amount) => expect(amountOf(text)).toBe(amount));

test('writes amounts without losing anything', () => {
  expect([2 ** 30, 192 * 2 ** 20, 1000, 1536 * 2 ** 20].map(writeBytes)).toEqual(['1Gi', '192Mi', '1000', '1536Mi']);
  expect([2, 0.25, 1.5].map(writeCores)).toEqual(['2', '250m', '1500m']);
});

const at = (text: string) => Date.parse(text);
const next = (rule: string, after: string) => new Date(nextRun(readRule(rule)!, at(after))!).toISOString();

test('finds the next run of a schedule', () => {
  expect(next('*/15 * * * *', '2027-01-01T10:07:30Z')).toBe('2027-01-01T10:15:00.000Z');
  expect(next('0 4 * * 0', '2027-01-01T10:00:00Z')).toBe('2027-01-03T04:00:00.000Z');
  expect(next('30 2 1 * *', '2027-01-01T10:00:00Z')).toBe('2027-02-01T02:30:00.000Z');
  expect(next('0 0 13 * fri', '2027-01-01T10:00:00Z')).toBe('2027-01-08T00:00:00.000Z');
  expect(next('0 0 29 2 *', '2027-01-01T10:00:00Z')).toBe('2028-02-29T00:00:00.000Z');
  expect(next('@weekly', '2027-01-01T10:00:00Z')).toBe('2027-01-03T00:00:00.000Z');
  expect(readRule('every day')).toBeUndefined();
  expect(readRule('61 * * * *')).toBeUndefined();
});

test('knows when a schedule is a fixed time', () => {
  const now = at('2027-01-01T10:00:00Z');
  expect(everyOf(readRule('*/5 * * * *')!, now)).toBe(300_000);
  expect(everyOf(readRule('0 3 * * *')!, now)).toBe(86_400_000);
  expect(everyOf(readRule('0 8,20 * * 1')!, now)).toBeUndefined();
});

test('works out the time zone from the last run', () => {
  const rule = readRule('0 3 * * *')!;
  expect(offsetOf(rule, undefined, at('2027-01-01T03:00:00Z'), 3_600_000)).toBe(0);
  expect(offsetOf(rule, 'Europe/Amsterdam', at('2027-01-01T02:00:00Z'), 0)).toBe(3_600_000);
  expect(offsetOf(rule, 'Asia/Tokyo', undefined, 0)).toBeUndefined();
});

test('compares versions and ranges of charts', () => {
  const version = (text: string) => readVersion(text)!;
  expect(compareVersions(version('v1.36.6+k3s2'), version('v1.36.6+k3s1'))).toBeGreaterThan(0);
  expect(compareVersions(version('v1.37.0'), version('v1.36.9+k3s1'))).toBeGreaterThan(0);
  const target = version('v1.37.4+k3s1');
  const ranges = [
    '>=1.25.0-0',
    '^1.20.0-0',
    '>= 1.30 < 1.38',
    '1.37.x',
    '>=1.29.0 || ^2.0.0',
    '<1.37.0',
    '~1.36.0',
    '>=1.25.0 <1.37.0-0',
    '>1.37',
    '<=1.37',
  ];
  expect(ranges.map((range) => allows(range, target))).toEqual([
    true,
    true,
    true,
    true,
    true,
    false,
    false,
    false,
    false,
    true,
  ]);
});
