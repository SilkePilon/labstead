import { expect, test } from 'vitest';
import { samplesOf } from '../metrics.ts';
import { hostOf, problemOf } from '../values.ts';

test('reads metrics with difficult labels', () => {
  expect(samplesOf('a{x="1 \\"two\\", {3}",y="C:\\\\n"} 1.5e3')).toEqual([
    { name: 'a', labels: { x: '1 "two", {3}', y: 'C:\\n' }, value: 1500 },
  ]);
});

test('says what is wrong in short words', () => {
  expect(problemOf('connect ECONNREFUSED 192.0.2.5:80')).toBe('Connection refused');
  expect(problemOf('dial tcp: lookup wiki on 127.0.0.11:53: no such host')).toBe('The name is not known');
  expect(problemOf('Request failed with status code 502')).toBe('HTTP 502');
  expect(problemOf('context deadline exceeded')).toBe('No answer in time');
  expect(problemOf('')).toBeUndefined();
  expect(hostOf('https://app.example.com:8443/x')).toBe('app.example.com');
});
