import { markSecret } from '@labstead/sdk/runtime';
import { expect, it } from 'vitest';
import { noCallbacks, useHost } from './setup.ts';

it('takes the secrets of the connection out of printed lines', async () => {
  const printed: unknown[] = [];
  const { call } = useHost({
    fields: { key: 'very-secret-key' },
    secrets: ['key'],
    callbacks: { ...noCallbacks, print: (...args) => printed.push(args) },
  });
  await call('print', ['curl -H very-secret-key', null]);
  await call('print', ['broken', 'error']);
  expect(printed).toEqual([
    [`curl -H ${markSecret('key')}`, undefined],
    ['broken', 'error'],
  ]);
});
