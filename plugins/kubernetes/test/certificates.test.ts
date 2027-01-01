import { expect, test } from 'vitest';
import type { Snapshot } from '../src/live/cluster.ts';
import { slimCertificate } from '../src/live/slim.ts';
import { managedCertificates, readFailures } from '../src/read/certificates.ts';

const now = Date.UTC(2027, 0, 1, 12);
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString().replace('.000Z', 'Z');
const condition = (type: string, status: string, minutes: number, message: string) => ({
  ...{ type, status, message },
  lastTransitionTime: ago(minutes),
});
const snapshot = (name: string, status: object) =>
  ({
    certificates: [
      slimCertificate({
        metadata: { name, namespace: 'web', uid: name },
        spec: { dnsNames: [`${name}.home.example`], secretName: `${name}-tls`, issuerRef: { name: 'letsencrypt' } },
        status,
      } as never),
    ],
  }) as Snapshot;
const dates = { notBefore: '2026-11-01T00:00:00Z', notAfter: '2027-01-30T00:00:00Z' };

test('says nothing about a certificate that is fine or just being made', () => {
  const ready = [condition('Ready', 'True', 9000, 'Certificate is up to date and has not expired')];
  expect(readFailures(snapshot('wiki', { ...dates, conditions: ready }), now)).toEqual([]);
  const fresh = [condition('Ready', 'False', 3, 'Issuing certificate as Secret does not exist')];
  expect(readFailures(snapshot('shop', { conditions: fresh }), now)).toEqual([]);
});

test('tells when a certificate was never issued', () => {
  const waiting = [condition('Ready', 'False', 30, 'Issuing certificate as Secret does not exist')];
  const found = snapshot('shop', { conditions: waiting });
  expect(readFailures(found, now)).toMatchObject([
    {
      name: 'Certificate shop.home.example was not issued',
      level: 'bad',
      why: 'The issuer letsencrypt did not issue it',
    },
  ]);
  expect(managedCertificates(found, new Map())).toEqual([]);
});

test('tells when a renewal failed while the old certificate still works', () => {
  const message = 'The certificate request has failed to complete and will be retried: DNS problem';
  const found = snapshot('photos', {
    ...dates,
    lastFailureTime: ago(5),
    conditions: [condition('Ready', 'True', 9000, 'Up to date'), condition('Issuing', 'False', 5, message)],
  });
  expect(readFailures(found, now)).toMatchObject([
    { name: 'Certificate photos.home.example was not renewed', level: 'look', why: message, since: now - 300_000 },
  ]);
  expect(managedCertificates(found, new Map([['web/photos-tls', 'aabb']]))).toMatchObject([
    { problem: message, fingerprint: 'aabb', renews: true },
  ]);
});
