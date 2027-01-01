import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { markSecret } from '@labstead/sdk/runtime';
import { describe, expect, test } from 'vitest';
import { MemoryTrust, serve, take, text, useHost } from './setup.ts';

const json = (value: unknown) => JSON.stringify(value);

function makeCertificate() {
  const folder = mkdtempSync(join(tmpdir(), 'labstead-host-'));
  const key = join(folder, 'key');
  const cert = join(folder, 'cert');
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'ec',
      '-pkeyopt',
      'ec_paramgen_curve:prime256v1',
      '-nodes',
      '-keyout',
      key,
      '-out',
      cert,
      '-days',
      '2',
      '-subj',
      '/CN=nas',
    ],
    { stdio: 'ignore' },
  );
  const made = { key: readFileSync(key, 'utf8'), cert: readFileSync(cert, 'utf8') };
  rmSync(folder, { recursive: true });
  return made;
}

describe('requests', () => {
  test('reads JSON, text and nothing', async () => {
    const { address } = await serve((request, response) => {
      if (request.url === '/base/json') response.setHeader('content-type', 'application/json').end('{"a":1}');
      else if (request.url === '/base/plain') response.end('Ok.');
      else if (request.url === '/base/broken') response.setHeader('content-type', 'application/json').end('Ok.');
      else response.writeHead(204).end();
    });
    const { get } = useHost({ link: { address: `${address}/base/` } });
    expect(await get('/json')).toEqual({ a: 1 });
    expect(await get('plain')).toBe('Ok.');
    expect(await get('/broken')).toBe('Ok.');
    expect(await get('/nothing')).toBeNull();
  });

  test('sends queries, forms, files, JSON and raw bodies', async () => {
    const { address } = await serve(async (request, response) => {
      let body = '';
      for await (const chunk of request) body += chunk;
      response.setHeader('content-type', 'application/json');
      response.end(json({ method: request.method, url: request.url, type: request.headers['content-type'], body }));
    });
    const { get } = useHost({ link: { address } });
    expect(await get('/a?x=1', { query: { y: [1, 2], z: 'a b', none: undefined } })).toMatchObject({
      method: 'GET',
      url: '/a?x=1&y=1&y=2&z=a+b',
    });
    expect(await get('/', { form: { a: 'x y', b: true } })).toMatchObject({ method: 'POST', body: 'a=x+y&b=true' });
    expect(
      await get('/', { json: { a: 1 }, method: 'PATCH', headers: { 'Content-Type': 'application/merge-patch+json' } }),
    ).toMatchObject({
      method: 'PATCH',
      type: 'application/merge-patch+json',
      body: '{"a":1}',
    });
    const sent = await get('/', { form: { a: 1 }, files: { file: { name: 'x.txt', data: 'hello' } } });
    expect(sent.type).toMatch(/^multipart\/form-data; boundary=/);
    expect(sent.body).toContain('name="file"; filename="x.txt"');
  });

  test('puts in the secrets and hides them in every answer', async () => {
    const key = 'very "secret" & long/key';
    const { address } = await serve(async (request, response) => {
      let body = '';
      for await (const chunk of request) body += chunk;
      const { authorization, 'x-key': header } = request.headers;
      if (request.url?.startsWith('/fail')) response.writeHead(500).end(json({ message: `bad key ${header}` }));
      else
        response
          .setHeader('content-type', 'application/json')
          .end(json({ seen: header === key, url: request.url, authorization, body, echo: header }));
    });
    const { get, call } = useHost({
      link: { address, fields: { address, key }, headers: { 'X-Key': '{key}' } },
      secrets: ['key'],
    });
    const marker = markSecret('key');
    const answer = await get(`/a/${marker}?k=${marker}`, { json: { deep: [marker] } });
    expect(answer.seen).toBe(true);
    expect(answer.echo).toBe(marker);
    expect(json(answer)).not.toContain('secret');
    const basic = await get('/', { headers: { Authorization: `Basic ${btoa(`alex:${marker}`)}` } });
    expect(atob(basic.authorization.split(' ')[1])).toBe(`alex:${key}`);
    const error = await get('/fail').catch((problem) => problem);
    expect(error).toMatchObject({ name: 'HttpError', code: 'service', status: 500 });
    expect(json([error.message, error.details])).not.toContain('secret" &');
    const raw = (await call('http.fetch', ['/', {}])) as { body: Uint8Array };
    expect(Buffer.from(raw.body).toString()).not.toContain('long/key');
  });

  test('leaves out a header or query with an empty field', async () => {
    const { address } = await serve((request, response) =>
      response.end(json([request.url, request.headers.authorization ?? null])),
    );
    const link = { address, headers: { Authorization: 'Bearer {token}' }, query: { key: '{token}', v: '2' } };
    expect(await useHost({ link }).get('/')).toEqual(['/?v=2', null]);
    expect(await useHost({ link: { ...link, fields: { token: 't' } } }).get('/')).toEqual(['/?key=t&v=2', 'Bearer t']);
    const basic = { user: '{user}', password: '{password}' };
    expect(await useHost({ link: { address, basic } }).get('/')).toEqual(['/', null]);
    expect(await useHost({ link: { address, basic, fields: { user: 'alex' } } }).get('/')).toEqual([
      '/',
      `Basic ${btoa('alex:')}`,
    ]);
  });

  test('hides a secret that is split over two chunks', async () => {
    const { address } = await serve(async (_request, response) => {
      response.write('start verysec');
      await wait(30);
      response.write('retvalue end');
      await wait(30);
      response.end(' verysec');
    });
    const { call } = useHost({ link: { address, fields: { key: 'verysecretvalue' } }, secrets: ['key'] });
    const { body } = (await call('http.fetch', ['/', {}])) as { body: unknown };
    expect(text(await take(body))).toBe(`start ${markSecret('key')} end verysec`);
  });

  test('unpacks gzip and brotli, also while streaming', async () => {
    const { address } = await serve((request, response) => {
      const packed = request.url === '/gzip' ? gzipSync('{"a":1}') : brotliCompressSync('{"a":2}');
      response.writeHead(200, { 'content-encoding': request.url === '/gzip' ? 'gzip' : 'br' }).end(packed);
    });
    const { get, call } = useHost({ link: { address } });
    expect(await get('/gzip')).toEqual({ a: 1 });
    expect(await get('/br')).toEqual({ a: 2 });
    const { body } = (await call('http.fetch', ['/gzip', {}])) as { body: unknown };
    expect(text(await take(body))).toBe('{"a":1}');
  });

  test('tries safe requests again, never others', async () => {
    const seen: Record<string, number> = {};
    const { address } = await serve((request, response) => {
      const count = (seen[request.method!] = (seen[request.method!] ?? 0) + 1);
      if (count < 3) return void request.socket.destroy();
      response.end('fine');
    });
    const { get } = useHost({ link: { address } });
    expect(await get('/')).toBe('fine');
    await expect(get('/', { method: 'POST' })).rejects.toMatchObject({ code: 'connect' });
    expect(seen).toEqual({ GET: 3, POST: 1 });
  });

  test('uses connections again and stops too large and too slow answers', async () => {
    let connections = 0;
    const { address, server } = await serve(async (request, response) => {
      if (request.url === '/slow') return;
      if (request.url === '/large') {
        const block = Buffer.alloc(2 ** 20);
        response.setMaxListeners(0);
        for (let sent = 0; sent < 60 && !response.destroyed; sent++)
          if (!response.write(block)) await new Promise((go) => response.once('drain', go).once('close', go));
      }
      response.end('ok');
    });
    server.on('connection', () => connections++);
    const { get } = useHost({ link: { address } });
    for (let round = 0; round < 5; round++) await get('/');
    expect(connections).toBe(1);
    await expect(get('/slow', { timeout: '100ms' })).rejects.toMatchObject({ code: 'timeout' });
    await expect(get('/large')).rejects.toMatchObject({ code: 'large' });
  });

  test('explains what is wrong', async () => {
    const { address } = await serve((request, response) => response.writeHead(Number(request.url!.slice(1))).end());
    const { get } = useHost({ link: { address } });
    await expect(get('/401')).rejects.toMatchObject({ code: 'login', status: 401 });
    await expect(get('/403')).rejects.toMatchObject({ code: 'denied' });
    await expect(get('/404')).rejects.toMatchObject({ code: 'missing' });
    expect(await get('/404', { ok: [404] })).toBeNull();
    await expect(useHost({ link: { address: 'http://127.0.0.1:1' } }).get('/')).rejects.toMatchObject({
      code: 'refused',
    });
    await expect(useHost({ link: { address: 'http://nothing.invalid' } }).get('/')).rejects.toMatchObject({
      code: 'name',
    });
    await expect(useHost({ link: { address: address.replace('http', 'https') } }).get('/')).rejects.toMatchObject({
      code: 'connect',
    });
  });
});

describe('addresses', () => {
  test('only the address of the connection and the list', async () => {
    const other = await serve((_request, response) => response.end('other'));
    const { address } = await serve((request, response) => {
      if (request.url === '/away') response.writeHead(302, { location: `${other.address}/` }).end();
      else if (request.url === '/near') response.writeHead(302, { location: '/end' }).end();
      else response.end(request.headers['x-key'] ? 'with key' : 'no key');
    });
    const link = { address, fields: { server: `127.0.0.1:${other.port}` }, headers: { 'X-Key': 'a' } };
    const closed = useHost({ link });
    expect(await closed.get(`${address}/`)).toBe('with key');
    expect(await closed.get('/near')).toBe('with key');
    await expect(closed.get(other.address)).rejects.toMatchObject({ code: 'blocked' });
    await expect(closed.get('/away')).rejects.toMatchObject({ code: 'blocked' });
    const open = useHost({ link, reach: ['{server}'] });
    expect(await open.get('/away')).toBe('other');
    await expect(useHost({ link, reach: ['127.0.0.1:1'] }).get(other.address)).rejects.toMatchObject({
      code: 'blocked',
    });
  });

  test('a public name that leads inside is refused', async () => {
    const { port } = await serve((_request, response) => response.end('inside'));
    const url = `http://localtest.me:${port}/`;
    await expect(useHost({ reach: [`localtest.me:${port}`] }).get(url)).rejects.toMatchObject({
      code: expect.stringMatching(/blocked|name/),
    });
  });
});

describe('certificates', () => {
  test('the first one is remembered, another one is refused', async () => {
    const trust = new MemoryTrust();
    const answer = (_request: unknown, response: { end(text: string): void }) => response.end('safe');
    const first = await serve(answer, makeCertificate());
    const link = { address: first.address };
    expect(await useHost({ link, trust }).get('/')).toBe('safe');
    const place = `one 127.0.0.1:${first.port}`;
    expect(trust.seen.get(place)).toMatchObject({ kind: 'certificate', subject: 'nas' });
    trust.seen.set(place, { kind: 'certificate', fingerprint: 'another' });
    await expect(useHost({ link, trust }).get('/')).rejects.toMatchObject({
      code: 'changed',
      details: { before: 'another' },
    });
    expect(await useHost({ link: { ...link, anyCertificate: true }, trust }).get('/')).toBe('safe');
  });
});

describe('sessions and cookies', () => {
  test('signs in once, also for many requests, and again after 401', async () => {
    let logins = 0;
    let valid = '';
    const { address } = await serve((request, response) => {
      if (request.url === '/login') {
        valid = `sid=${++logins}`;
        response.setHeader('set-cookie', `${valid}; Path=/; HttpOnly`).end(`token-${logins}`);
      } else if (request.headers.cookie !== valid || request.headers['x-token'] !== `token-${logins}`)
        response.writeHead(401).end();
      else response.end('in');
    });
    const ready = useHost({ link: { address, cookies: true } });
    const { link } = ready.context;
    link.openSession = async () => ({
      headers: {
        'X-Token': String(
          await ready.call('http.json', ['/login', { method: 'POST' }], { context: { link, opening: true } }),
        ),
      },
    });
    expect(await Promise.all([ready.get('/'), ready.get('/'), ready.get('/')])).toEqual(['in', 'in', 'in']);
    expect(logins).toBe(1);
    valid = 'expired';
    expect(await Promise.all([ready.get('/'), ready.get('/')])).toEqual(['in', 'in']);
    expect(logins).toBe(2);
  });
});

describe('streams', () => {
  test('reads events and closes the connection when the reader stops', async () => {
    const { address, sockets } = await serve(async (_request, response) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.write(': hello\n\nid: 7\nevent: state\ndata: a\nda');
      await wait(20);
      response.write('ta: b\r\n\r\n');
      response.write('data: {"x":1}\n\n');
    });
    const { call } = useHost({ link: { address } });
    expect(await take(await call('http.events', ['/', {}]), 2)).toEqual([
      { event: 'state', data: 'a\nb', id: '7' },
      { event: 'message', data: '{"x":1}', id: '7' },
    ]);
    await wait(50);
    expect(sockets.size).toBe(0);
  });

  test('closing the box ends waiting readers', async () => {
    const { address, sockets } = await serve((_request, response) => void response.write('x'));
    const { call, host } = useHost({ link: { address } });
    const { body } = (await call('http.fetch', ['/', {}])) as unknown as { body: AsyncIterator<Uint8Array> };
    await body.next();
    const waiting = body.next();
    host.closeBox('box');
    await expect(waiting).rejects.toMatchObject({ code: 'stopped' });
    await wait(50);
    expect(sockets.size).toBe(0);
  });
});
