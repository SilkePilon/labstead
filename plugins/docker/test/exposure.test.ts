import { expect, test } from 'vitest';
import { exposureOf } from '../src/setup/words.ts';

test('calls an app public only when something proves it', () => {
  const open = [{ ip: '0.0.0.0', outside: 8080 }];
  expect(exposureOf(open, ['photos.example.com'])).toBeUndefined();
  expect(exposureOf([], ['photos.example.com'])).toBeUndefined();
  expect(exposureOf([{ ip: '127.0.0.1', outside: 8080 }], ['photos.example.com'])).toBeUndefined();
  expect(exposureOf(open, ['photos.lan'])).toBe('local');
  expect(exposureOf(open, [])).toBe('private');
  expect(exposureOf([{ ip: '127.0.0.1', outside: 8080 }], [])).toBe('local');
  expect(exposureOf([{ ip: '8.8.4.4', outside: 8080 }], [])).toBe('public');
});
