import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type RequestListener } from 'node:http';
import { createServer as createSecure } from 'node:https';
import { type AddressInfo, createServer as createPlain, type Server } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readCertificate } from '../../src/checks/certificates.ts';
import { probe } from '../../src/checks/probe.ts';
import { checkTarget, parse, targetsOf, textOf } from '../../src/checks/target.ts';

const servers: Server[] = [];
let folder = '';
let pair: { key: Buffer; cert: Buffer };
beforeAll(() => {
  folder = mkdtempSync('/tmp/labstead-checks-');
  const files = { key: `${folder}/key.pem`, cert: `${folder}/cert.pem` };
  const more = [
    '-newkey',
    'ec',
    '-pkeyopt',
    'ec_paramgen_curve:prime256v1',
    '-nodes',
    '-days',
    '40',
    '-subj',
    '/CN=home.example',
    '-addext',
    'subjectAltName=DNS:home.example,DNS:*.home.example',
  ];
  execFileSync('openssl', ['req', '-x509', ...more, '-keyout', files.key, '-out', files.cert], { stdio: 'ignore' });
  pair = { key: readFileSync(files.key), cert: readFileSync(files.cert) };
});
afterAll(() => {
  for (const server of servers) server.close();
  rmSync(folder, { recursive: true });
});
const listen = async <S extends Server>(server: S) => {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
};
const web = (answer: RequestListener) => listen(createServer(answer));
const at = (text: string) => probe(parse(text)!, 400);

describe('probe', () => {
  it('counts a login page, a redirect and a refusal as up, and a server error as down', async () => {
    const port = await web((request, response) => {
      response.writeHead(Number(request.url!.slice(1)), { location: '/login' }).end('x');
    });
    for (const status of [200, 302, 401, 403, 404])
      expect(await at(`http://127.0.0.1:${port}/${status}`)).toMatchObject({ ok: true, status });
    expect(await at(`http://127.0.0.1:${port}/502`)).toMatchObject({ ok: false, problem: 'HTTP 502' });
  });

  it('accepts its own certificates and reads them', async () => {
    const port = await listen(createSecure(pair, (_, response) => response.end('x')));
    expect(await at(`https://127.0.0.1:${port}`)).toMatchObject({ ok: true, status: 200 });
    const seen = await readCertificate('127.0.0.1', port);
    expect(seen).toMatchObject({ hosts: ['home.example', '*.home.example'], issuer: 'home.example' });
    expect(Math.round((seen!.expiresAt - Date.now()) / 86_400_000)).toBe(40);
    expect(await readCertificate('127.0.0.1', await web((_, response) => response.end()))).toBeNull();
  });

  it('opens a port and says what is wrong', async () => {
    const silent = await listen(createPlain(() => {}));
    expect(await at(`tcp://127.0.0.1:${silent}`)).toMatchObject({ ok: true });
    expect(await at(`http://127.0.0.1:${silent}`)).toMatchObject({ ok: false, problem: 'No answer' });
    const gone = createPlain();
    const port = await listen(gone);
    await new Promise((resolve) => gone.close(resolve));
    expect(await at(`tcp://127.0.0.1:${port}`)).toMatchObject({ ok: false, problem: 'Connection refused' });
    const other = await listen(createPlain((socket) => socket.end('SSH-2.0-x\r\n')));
    expect(await at(`http://127.0.0.1:${other}`)).toMatchObject({ ok: false, problem: 'No HTTP answer' });
  });
});

describe('targets', () => {
  it('tries the web before a plain port and never talks HTTP to a database', () => {
    const list = targetsOf({
      addresses: ['10.0.0.5:5432', '10.0.0.5:8096', '[fd00::1]:8443'],
      link: 'https://media.example.com/web',
    });
    expect(list.map(textOf)).toEqual([
      'http://10.0.0.5:8096',
      'https://10.0.0.5:8096',
      'https://[fd00::1]:8443',
      'http://[fd00::1]:8443',
      'https://media.example.com/web',
      'tcp://10.0.0.5:5432',
      'tcp://10.0.0.5:8096',
      'tcp://[fd00::1]:8443',
    ]);
    for (const target of list) expect(parse(textOf(target))).toEqual(target);
    expect(() => checkTarget('nothing')).toThrow('Use an address');
  });
});
