import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { calls } from '@labstead/protocol';
import type { Received } from '@labstead/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createApp } from '../src/http/server.ts';
import { itemOf, testParts } from './kit/parts.ts';
import { PASSWORD, Stream, startTest, type TestServer, type Visitor } from './kit/server.ts';

describe('http', () => {
  let server: TestServer;
  let owner: Visitor;
  const received: Received[] = [];
  const shell = { sent: [] as string[], size: [0, 0], closed: false };
  beforeAll(async () => {
    const parts = testParts();
    const { plugins } = parts;
    server = await startTest(
      {},
      {
        parts: {
          ...parts,
          items: (core) => {
            const fields = {
              cpu: { type: 'percent', history: true },
              memoryUsed: { type: 'bytes', history: true },
              os: { type: 'text' },
            };
            const list = [
              itemOf('machine', 'mini', { cpu: 12.5, memoryUsed: 1024, os: 'Linux', name: 'Mi"ni' } as never),
            ];
            core.live.source('items:machine', () => list);
            return Object.assign(Object.create(parts.items!(core)), {
              kinds: () => [{ id: 'machine', name: 'Machine', fields }],
              all: () => list,
            });
          },
          plugins: (core) =>
            Object.assign(Object.create(plugins!(core)), {
              receive: async (_: string, request: Received) => {
                received.push(request);
                return { status: 202, json: { ok: true }, headers: { 'set-cookie': 'a=b', 'x-answer': '1' } };
              },
            }),
        },
        modules: [
          (core) => ({
            name: 'terminal',
            start() {
              core.api.routes.get('/api/extra', (c) => c.json({ ok: true }));
              core.api.terminal(async (_, query) => {
                let give: (text: string) => void = () => {};
                const waiting: string[] = [`hello ${query.get('id')}`];
                return {
                  async send(data) {
                    shell.sent.push(String(Buffer.from(data as Uint8Array)));
                    give(`got ${shell.sent.length}`);
                  },
                  async resize(cols, rows) {
                    shell.size = [cols, rows];
                  },
                  async end() {},
                  close() {
                    shell.closed = true;
                  },
                  async *[Symbol.asyncIterator]() {
                    for (;;) yield Buffer.from(waiting.shift() ?? (await new Promise<string>((done) => (give = done))));
                  },
                };
              });
            },
          }),
        ],
      },
    );
    owner = await server.owner();
  });
  afterAll(() => server.clean());

  it('closes every route that is not on the public list', async () => {
    const open = new Set([
      'GET /health',
      'GET /api/boot',
      'POST /api/call/:name',
      'ALL /api/auth/*',
      'GET /.well-known/:name{oauth.+}',
      'GET /logos/:slug',
      'ALL /in/*',
      'GET /*',
      'ALL /*',
      'ALL /mcp',
      'ALL /api/*',
    ]);
    const routes = [...new Set(createApp(server.core).routes.map(({ method, path }) => `${method} ${path}`))].filter(
      (route) => !open.has(route),
    );
    expect(routes.length).toBeGreaterThan(5);
    for (const route of routes) {
      const [method, path] = route.split(' ') as [string, string];
      const answer = await server.visitor().fetch(path.replace(/:\w+/, 'x'), {
        method,
        ...(method === 'POST' ? { body: '{}', headers: { 'content-type': 'application/json' } } : {}),
      });
      expect([route, answer.status]).toEqual([route, 401]);
    }
  });
  it('closes every call without a session', async () => {
    for (const [name, { permission }] of Object.entries(calls)) {
      if (permission === 'open') continue;
      expect([name, (await server.visitor().post(`/api/call/${name}`, {})).status]).toEqual([name, 401]);
    }
    expect(
      Object.entries(calls)
        .filter(([, call]) => call.permission === 'open')
        .map(([name]) => name),
    ).toEqual(['login.claim', 'login.ticket', 'login.password', 'login.enter', 'login.provider']);
  });
  it('shows no version before signing in', async () => {
    const visitor = server.visitor();
    for (const path of ['/health', '/api/boot', '/']) {
      const answer = await visitor.fetch(path);
      expect((await answer.text()) + JSON.stringify([...answer.headers])).not.toContain(server.config.version);
    }
  });
  it('puts safe data into the page with a strict policy', async () => {
    await owner.call('settings.save', { name: '</script><b>' });
    const answer = await owner.fetch('/');
    const html = await answer.text();
    const boot = /<script id="boot" type="application\/json">(.*?)<\/script>/.exec(html)![1]!;
    expect(JSON.parse(boot).settings.name).toBe('</script><b>');
    const policy = answer.headers.get('content-security-policy')!;
    expect(policy).toContain(`'sha256-${createHash('sha256').update('self.x=1').digest('base64')}'`);
    expect(/script-src ([^;]*)/.exec(policy)![1]).not.toContain('unsafe');
    expect(answer.headers.get('cache-control')).toBe('no-store');
    expect(answer.headers.get('x-content-type-options')).toBe('nosniff');
    await owner.call('settings.save', { name: 'Home' });
  });
  it('serves files with caching, types and compression', async () => {
    const visitor = server.visitor();
    const script = await visitor.fetch('/_next/static/a.js', { headers: { 'accept-encoding': 'gzip, br' } });
    expect(script.headers.get('cache-control')).toContain('immutable');
    expect(script.headers.get('content-type')).toContain('text/javascript');
    expect(script.headers.get('content-encoding')).toBe('br');
    expect(brotliDecompressSync(Buffer.from(await script.arrayBuffer())).toString()).toContain('const a');
    const zipped = await visitor.fetch('/_next/static/a.js', { headers: { 'accept-encoding': 'gzip' } });
    expect(gunzipSync(Buffer.from(await zipped.arrayBuffer())).toString()).toContain('const a');
    expect(
      (await visitor.fetch('/_next/static/a.js', { headers: { 'if-none-match': script.headers.get('etag')! } })).status,
    ).toBe(304);
    writeFileSync(join(server.config.site, '_next/static/a.js.br'), 'ready made');
    expect(await (await visitor.fetch('/_next/static/a.js', { headers: { 'accept-encoding': 'br' } })).text()).toBe(
      'ready made',
    );
    expect((await visitor.fetch('/agent')).headers.get('content-type')).toContain('text/html');
    for (const path of ['/missing.js', '/../package.json', '/%2e%2e/%2e%2e/etc/passwd.txt', '/.env', '/%00.js', '/%zz'])
      expect([path, (await visitor.fetch(path)).status >= 400]).toEqual([path, true]);
  });
  it('works below a path', async () => {
    const below = server.visitor({ 'x-forwarded-prefix': '/lab' });
    const html = await (await below.fetch('/lab/')).text();
    expect(html).toContain('src="/lab/_next/static/a.js"');
    expect(html).toContain('"base":"/lab"');
    expect((await below.fetch('/lab/_next/static/a.js')).status).toBe(200);
    expect(await (await below.fetch('/')).text()).toContain('"base":"/lab"');
    const entered = await below.post('/lab/api/call/login.enter', { name: 'Alex', password: PASSWORD });
    expect(entered.headers.getSetCookie().join()).toContain('Path=/lab');
    expect(await (await below.fetch('/lab/api/boot')).json()).toMatchObject({ me: { name: 'Alex' } });
    expect(await server.visitor({ 'x-forwarded-prefix': '/"><script>' }).boot()).toMatchObject({ base: '' });
  });
  it('refuses writes from other sites', async () => {
    for (const headers of [
      { origin: 'https://evil.example.net' },
      { origin: 'null' },
      { 'sec-fetch-site': 'cross-site' },
      { 'sec-fetch-site': 'same-site', origin: server.base },
    ])
      expect((await owner.post('/api/call/settings.file', {}, headers as Record<string, string>)).status).toBe(403);
    expect((await owner.post('/api/call/settings.file', {}, { origin: server.base })).status).toBe(200);
    expect(
      (
        await owner.post(
          '/api/call/settings.file',
          {},
          { origin: 'https://lab.example.com', 'sec-fetch-site': 'same-origin' },
        )
      ).status,
    ).toBe(401);
    expect((await owner.fetch('/api/live', { headers: { origin: 'https://evil.example.net' } })).status).toBe(403);
    expect(
      (
        await owner.fetch('/api/call/settings.file', {
          method: 'POST',
          body: '{}',
          headers: { 'content-type': 'text/plain' },
        })
      ).status,
    ).toBe(400);
  });
  it('answers mistakes in words', async () => {
    const body = async (answer: Response) => ({ status: answer.status, ...((await answer.json()) as object) });
    expect(await body(await owner.post('/api/call/nothing', {}))).toMatchObject({
      status: 404,
      message: 'The call nothing does not exist',
    });
    expect(await body(await owner.post('/api/call/toString', {}))).toMatchObject({ status: 404 });
    expect(await body(await owner.post('/api/call/access.save', { id: 4 }))).toMatchObject({
      status: 422,
      fields: { id: expect.any(String) },
    });
    expect(
      await body(
        await owner.fetch('/api/call/settings.check', {
          method: 'POST',
          body: '{',
          headers: { 'content-type': 'application/json' },
        }),
      ),
    ).toMatchObject({ status: 400, message: 'The request is not valid JSON' });
    expect(await body(await owner.post('/api/call/settings.check', { text: 'x'.repeat(3_000_000) }))).toMatchObject({
      status: 413,
      message: expect.stringContaining('2 MB'),
    });
    expect(await body(await owner.fetch('/api/nothing'))).toMatchObject({ status: 404 });
  });
  it('lets other parts add routes behind the login', async () => {
    expect((await server.visitor().fetch('/api/extra')).status).toBe(401);
    expect(await (await owner.fetch('/api/extra')).json()).toEqual({ ok: true });
  });
  it('gives metrics only when they are on, and only with a token or session', async () => {
    expect((await owner.fetch('/metrics')).status).toBe(404);
    await owner.call('settings.save', { metrics: true });
    expect((await server.visitor().fetch('/metrics')).status).toBe(401);
    const { token } = await owner.call('access.addToken', { name: 'Prometheus' });
    const text = await (await server.visitor({ authorization: `Bearer ${token}` }).fetch('/metrics')).text();
    expect(text).toContain(
      '# TYPE labstead_machine_cpu_percent gauge\nlabstead_machine_cpu_percent{id="mini",name="Mi\\"ni"} 12.5',
    );
    expect(text).toContain('labstead_machine_memory_used_bytes{id="mini",name="Mi\\"ni"} 1024');
    expect(text).not.toContain('os');
  });
  it('passes requests for plugins on without a session', async () => {
    const token = 'a'.repeat(32);
    const answer = await server.visitor({ cookie: 'secret=1' }).fetch(`/in/${token}/hook/now?x=1`, {
      method: 'PUT',
      body: 'ping',
      headers: { origin: 'https://git.example.com' },
    });
    expect(answer.status).toBe(202);
    expect(answer.headers.get('set-cookie')).toBeNull();
    expect(answer.headers.get('x-answer')).toBe('1');
    expect(answer.headers.get('content-security-policy')).toContain('sandbox');
    expect(received[0]).toMatchObject({ method: 'PUT', path: '/hook/now', query: { x: '1' }, text: 'ping' });
    expect(received[0]!.headers).not.toHaveProperty('cookie');
    expect((await server.visitor().fetch('/in/short')).status).toBe(404);
    expect((await server.visitor().fetch(`/in/${token}`, { method: 'POST', body: 'x'.repeat(1_100_000) })).status).toBe(
      413,
    );
  });
  it('takes the light logo that comes with the site', async () => {
    mkdirSync(join(server.config.site, 'logos'), { recursive: true });
    const draw = (fill: string) => `<svg xmlns="http://www.w3.org/2000/svg"><path fill="${fill}" d="M0 0h9v9z"/></svg>`;
    writeFileSync(join(server.config.site, 'logos/github.svg'), draw('#181717'));
    writeFileSync(join(server.config.site, 'logos/github-light.svg'), draw('#fff'));
    writeFileSync(join(server.config.site, 'logos/proxmox.svg'), draw('#e57000'));
    writeFileSync(join(server.config.site, 'logos/proxmox-light.svg'), draw('#eee'));
    writeFileSync(join(server.config.site, 'logos/docker.svg'), draw('#1d63ed'));
    const colorOf = async (slug: string) =>
      /fill="([^"]+)"/.exec(await (await server.visitor().fetch(`/logos/${slug}`)).text())?.[1];
    expect(await colorOf('github')).toBe('#fff');
    expect(await colorOf('proxmox')).toBe('#eee');
    expect(await colorOf('docker')).toBe('#1d63ed');
  });
  it('draws a black logo without a light version in a light color', async () => {
    mkdirSync(join(server.config.site, 'logos'), { recursive: true });
    const draw = (rest: string) => `<svg xmlns="http://www.w3.org/2000/svg"><path${rest} d="M0 0h9v9z"/></svg>`;
    writeFileSync(join(server.config.site, 'logos/whale.svg'), draw(' fill="#000"'));
    writeFileSync(join(server.config.site, 'logos/plain.svg'), draw(''));
    const textOf = async (slug: string) => (await server.visitor().fetch(`/logos/${slug}`)).text();
    expect(await textOf('whale')).toContain('<path fill="#e6e8ec"');
    expect(await textOf('plain')).toContain('<svg fill="#e6e8ec"');
  });
  it('serves logos, first its own', async () => {
    mkdirSync(join(server.config.site, 'logos'), { recursive: true });
    writeFileSync(join(server.config.site, 'logos/jellyfin.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    const logo = await server.visitor().fetch('/logos/jellyfin');
    expect(logo.headers.get('content-type')).toBe('image/svg+xml');
    expect(logo.headers.get('content-security-policy')).toContain('sandbox');
    for (const slug of ['nothing', '..%2Fsecret', 'a%00'])
      expect((await owner.fetch(`/logos/${slug}`)).status).toBe(404);
  });
  it('opens a terminal over a websocket', async () => {
    const url = `ws://127.0.0.1:${server.port}/api/terminal?id=mini`;
    const cookie = [...owner.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    const host = `localhost:${server.port}`;
    const refused = (headers: Record<string, string>) =>
      new Promise<number>((done) =>
        new WebSocket(url, { headers: { host, ...headers } })
          .on('unexpected-response', (_, answer) => done(answer.statusCode!))
          .on('error', () => {}),
      );
    expect(await refused({})).toBe(401);
    expect(await refused({ cookie, origin: 'https://evil.example.net' })).toBe(403);
    const socket = new WebSocket(url, { headers: { host, cookie, origin: `http://${host}` } });
    const lines: string[] = [];
    const line = (text: string) =>
      new Promise<void>((done) => {
        const look = () => lines.includes(text) && done();
        socket.on('message', () => setImmediate(look));
        look();
      });
    socket.on('message', (data) => lines.push(String(data)));
    await line('hello mini');
    socket.send(JSON.stringify({ type: 'size', cols: 120, rows: 40 }));
    socket.send(Buffer.from('ls\r'));
    await line('got 1');
    expect(shell).toMatchObject({ sent: ['ls\r'], size: [120, 40], closed: false });
    socket.close();
    await new Promise((done) => socket.on('close', done));
    await new Promise((done) => setTimeout(done, 30));
    expect(shell.closed).toBe(true);
  });
});

describe('stopping and starting', () => {
  it('stops quickly with open pages and keeps the data', async () => {
    const server = await startTest();
    const owner = await server.owner();
    const stream = await Stream.open(owner, ['me']);
    const idle = connect(server.port, '127.0.0.1');
    idle.on('error', () => {});
    const from = Date.now();
    await server.stop();
    expect(Date.now() - from).toBeLessThan(1500);
    expect(await stream.close()).toBe(true);
    expect(existsSync(join(server.config.data, 'labstead.db-wal'))).toBe(false);
    const again = await startTest({}, { data: server.config.data });
    await again.visitor().call('login.enter', { name: 'Alex', password: PASSWORD });
    await again.clean();
    await server.clean();
  });
  it('explains a port that is taken', async () => {
    const server = await startTest();
    await expect(startTest({ LABSTEAD_PORT: String(server.port) })).rejects.toThrow(
      `Port ${server.port} is already in use`,
    );
    await server.clean();
  });
  it('runs a demo without a login and without changes that reach out', async () => {
    const server = await startTest({ LABSTEAD_DEMO: '1' });
    const visitor = server.visitor({ host: 'demo.example.com' });
    expect(await visitor.boot()).toMatchObject({ state: 'ready', demo: true, me: { name: 'Alex' } });
    await expect(visitor.call('connections.save', { plugin: 'x', fields: {} })).rejects.toMatchObject({ status: 404 });
    await expect(visitor.call('access.invite', { name: 'Eve', level: 'admin' })).rejects.toThrow(
      'Not available in the demo',
    );
    await expect(visitor.call('login.enter', { name: 'Alex', password: PASSWORD })).rejects.toThrow(
      'Not available in the demo',
    );
    await visitor.call('settings.save', { name: 'Mine' });
    await server.clean();
  });
});
