import { describe, expect, test } from 'vitest';
import type { Any } from '../../_arr/api.ts';
import { readDomain } from '../domain.ts';
import { pastOf, rising } from '../rising.ts';

const labWith = () => {
  const kept = new Map<string, unknown>();
  const keep = {
    get: async (key: string) => kept.get(key),
    set: async (key: string, value: unknown) => void kept.set(key, value),
  };
  return { keep } as unknown as Any;
};
const bucket = (time: number, queries: number, blocked = 0) => ({ time, queries, blocked });

describe('a number that only rises, from counts per period', () => {
  test('adds what is new and never falls when old periods leave', async () => {
    const lab = labWith();
    expect(await rising(lab, [bucket(1, 10, 4), bucket(2, 5, 1)])).toEqual({ queries: 15, blocked: 5 });
    expect(await rising(lab, [bucket(1, 10, 4), bucket(2, 8, 2)])).toEqual({ queries: 18, blocked: 6 });
    expect(await rising(lab, [bucket(2, 9, 2), bucket(3, 7, 7)])).toEqual({ queries: 26, blocked: 13 });
    expect(await rising(lab, [])).toEqual({ queries: 26, blocked: 13 });
  });

  test('goes on after the service forgot everything', async () => {
    const lab = labWith();
    await rising(lab, [bucket(5, 100, 20)]);
    expect(await rising(lab, [bucket(5, 3, 1)])).toEqual({ queries: 103, blocked: 21 });
    expect(await rising(lab, [bucket(4, 50, 1)])).toEqual({ queries: 103, blocked: 21 });
  });

  test('gives the time before as a rising line', () => {
    const list = [bucket(20, 2, 1), bucket(10, 5, 0)];
    expect(pastOf(list, 'queries', 10)).toEqual([
      [10, 0],
      [20, 5],
      [30, 7],
    ]);
    expect(pastOf(list, 'clients', 10)).toEqual([]);
    expect(pastOf([], 'queries', 10)).toEqual([]);
  });
});

test('reads a domain from what people paste', () => {
  expect(readDomain(' https://Ads.Example.com/path?x=1 ')).toEqual({ domain: 'ads.example.com', below: false });
  expect(readDomain('*.example.com')).toEqual({ domain: 'example.com', below: true });
  for (const wrong of ['', 'example', '||example.com^', 'a b.com', undefined])
    expect(() => readDomain(wrong)).toThrow('Enter a domain such as example.com');
});
