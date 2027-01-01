import { HostError } from '@labstead/sdk/runtime';
import { expect, test } from 'vitest';
import { asFault } from '../../src/host/faults.ts';
import { refusal } from '../../src/host/http/read.ts';

test('keeps the words of a fault that comes out of a plugin', () => {
  const fault = asFault(Object.assign(new Error('Wrong key or password'), { code: 'login' }), '192.0.2.1:80');
  expect(fault).toBeInstanceOf(HostError);
  expect(fault).toMatchObject({ code: 'login', message: 'Wrong key or password' });
});

test('says what is wrong with a key without an address or a number', () => {
  expect(refusal(401, '', '192.0.2.1:80').message).toBe('Wrong key or password');
  expect(refusal(401, '{"message":"Token expired"}', '192.0.2.1:80').message).toBe('192.0.2.1:80: Token expired');
  expect(refusal(500, '', '192.0.2.1:80').message).toBe('192.0.2.1:80: The service reports an error (500)');
});
