import { expect, test } from 'vitest';
import { openDb } from '../../src/db/index.ts';
import { createTrust } from '../../src/host/trust.ts';
import { later } from './setup.ts';

test('remembers, replaces and forgets what was seen first', () => {
  const db = openDb(':memory:');
  later(() => db.close());
  const trust = createTrust(db);
  expect(trust.known('one', 'nas:443')).toBeUndefined();
  trust.remember('one', 'nas:443', { kind: 'certificate', fingerprint: 'AA', subject: 'nas' });
  trust.remember('one', 'nas:22', { kind: 'ssh', fingerprint: 'SHA256:x' });
  trust.remember('two', 'nas:443', { kind: 'certificate', fingerprint: 'BB' });
  trust.remember('one', 'nas:443', { kind: 'certificate', fingerprint: 'CC', until: 'Jan 1' });
  expect(trust.known('one', 'nas:443')).toBe('CC');
  expect(trust.list('one')).toMatchObject([
    { place: 'nas:22', kind: 'ssh' },
    { place: 'nas:443', fingerprint: 'CC', until: 'Jan 1', since: expect.any(Number) },
  ]);
  trust.forget('one', 'nas:22');
  expect(trust.list('one')).toHaveLength(1);
  trust.forget('one');
  expect(trust.list('one')).toEqual([]);
  expect(trust.known('two', 'nas:443')).toBe('BB');
});
