import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TLSSocket } from 'node:tls';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { openSite, person, removeSite, type Site, whoIs } from './site.ts';

const folder = mkdtempSync(join(tmpdir(), 'labstead-trust-'));
const certificate = (name: string) => {
  const [key, cert] = [join(folder, `${name}.key`), join(folder, `${name}.pem`)];
  const how = ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '30'];
  execFileSync('openssl', [...how, '-keyout', key, '-out', cert, '-subj', `/CN=${name}`], { stdio: 'ignore' });
  return { key: readFileSync(key), cert: readFileSync(cert) };
};
const first = certificate('first');
const second = certificate('second');
const sent: { under: string; key: string | undefined }[] = [];
const server = createServer(first, (request, response) => {
  const { subject } = (request.socket as TLSSocket).getCertificate() as { subject: { CN: string } };
  sent.push({ under: subject.CN, key: request.headers['x-key'] as string | undefined });
  const answers: Record<string, unknown> = {
    '/info': { version: '1' },
    '/apps': { apps: [], hosts: [] },
    '/parts': [],
    '/files': [],
  };
  const answer = answers[request.url!];
  response.writeHead(answer === undefined ? 404 : 200, { connection: 'close' });
  response.end(JSON.stringify(answer ?? {}));
});
let site: Site;
let address: string;
const shown = (id = 'house') => site.connection(id);
const swap = (to: typeof first) => {
  server.setSecureContext(to);
  server.closeAllConnections();
};
beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  address = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
  site = await openSite();
  await site.call('connections.save', { plugin: 'house', fields: { address, key: 'right' } });
  await site.call('plugins.turn', { id: 'wing', on: true });
  await site.until(() => shown()?.state === 'connected' && shown('wing')?.state === 'connected');
});
afterAll(async () => {
  await site.stop();
  server.closeAllConnections();
  server.close();
  removeSite(site);
  rmSync(folder, { recursive: true, force: true });
});

it('remembers a certificate, notices another one and waits for a person', async () => {
  const [known, ...more] = await site.call('connections.trusted', { id: 'house' });
  expect(more).toEqual([]);
  expect(known).toMatchObject({ kind: 'certificate', subject: 'first', place: address.slice(8) });
  expect(await site.call('connections.trusted', { id: 'wing' })).toEqual([known]);

  swap(second);
  site.core.plugins.refresh('house', { collector: 'apps' });
  await site.until(() => shown()?.state === 'failed');
  const { changed } = shown()!;
  expect(changed).toMatchObject({ kind: 'certificate', place: known!.place, before: known!.fingerprint });
  expect(changed!.now).not.toBe(changed!.before);

  const rename = { id: 'house', plugin: 'house', name: 'New name', fields: {} };
  await expect(site.call('connections.save', rename)).rejects.toMatchObject({ code: 'changed' });
  expect(await site.call('connections.test', { id: 'house', plugin: 'house', fields: {} })).toMatchObject({
    ok: false,
  });
  expect(sent.length).toBeGreaterThan(0);
  expect(sent.filter(({ under }) => under === 'second')).toEqual([]);

  const trust = { id: 'house', place: changed!.place };
  await expect(site.call('connections.trust', { ...trust, fingerprint: 'AA:BB' })).rejects.toMatchObject({
    status: 409,
  });
  await site.call('connections.trust', { ...trust, fingerprint: changed!.now });
  await site.until(() => shown()?.state === 'connected' && shown('wing')?.state === 'connected');
  expect(shown()?.changed).toBeUndefined();
  expect(sent.some(({ under, key }) => under === 'second' && key === 'right')).toBe(true);
  expect((await site.call('connections.trusted', { id: 'house' }))[0]?.fingerprint).toBe(changed!.now);
});

it('can forget a certificate, and shows a change only to people who manage plugins', async () => {
  const [known] = await site.call('connections.trusted', { id: 'house' });
  await site.call('connections.trust', { id: 'house', place: known!.place, fingerprint: null });
  swap(first);
  await site.until(() => shown()?.state === 'connected');
  const again = await site.until(async () => (await site.call('connections.trusted', { id: 'house' }))[0]);
  expect(again).toMatchObject({ subject: 'first' });
  const view = site.shapes.get('connections')!;
  const change = { kind: 'certificate', place: 'x', before: 'a', now: 'b' };
  expect(view(whoIs(person('Sam', 'block')), { ...shown()!, changed: change })).not.toHaveProperty('changed');
});
