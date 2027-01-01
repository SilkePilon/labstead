import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { WebSocket } from 'ws';
import { itemOf } from '../kit/parts.ts';
import { PASSWORD, Stream, startTest, Visitor } from '../kit/server.ts';

const folder = mkdtempSync(join(tmpdir(), 'labstead-proxies-'));
const server = await startTest({ LABSTEAD_LOG: 'warn' });
const owner = await server.owner();
await owner.call('setup.finish', { pages: null });
const to = `http://127.0.0.1:${server.port}`;
const write = (name: string, text: string) => {
  writeFileSync(join(folder, name), text, { mode: 0o644 });
  return join(folder, name);
};
const nginx = (more: string) => `server { listen PORT; location / { proxy_pass ${to}; ${more} } }`;
const proxies = [
  {
    name: 'nginx, nothing set',
    port: 18081,
    image: 'nginx:alpine',
    file: '/etc/nginx/conf.d/default.conf',
    text: nginx(''),
    secure: true,
  },
  {
    name: 'nginx, usual lines',
    port: 18082,
    image: 'nginx:alpine',
    file: '/etc/nginx/conf.d/default.conf',
    text: nginx(
      'proxy_set_header Host $http_host; proxy_http_version 1.1; proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade";',
    ),
  },
  {
    name: 'caddy',
    port: 18083,
    image: 'caddy:2-alpine',
    file: '/etc/caddy/Caddyfile',
    text: `{\n admin off\n}\nhttp://localhost:PORT {\n encode\n reverse_proxy ${to}\n}`,
  },
  {
    name: 'traefik with compression',
    port: 18084,
    image: 'traefik:v3',
    file: '/etc/traefik/all.yml',
    text: `http:\n  routers:\n    lab: { rule: "PathPrefix(\`/\`)", service: lab, middlewares: [small] }\n  middlewares:\n    small: { compress: {} }\n  services:\n    lab: { loadBalancer: { servers: [{ url: "${to}" }] } }\n`,
    args: [
      '--providers.file.watch=false',
      '--providers.file.filename=/etc/traefik/all.yml',
      '--entryPoints.web.address=:18084',
    ],
  },
];
const names = proxies.map((_, at) => `labstead-proxy-${at}`);
spawnSync('docker', ['rm', '-f', ...names], { stdio: 'ignore' });
try {
  proxies.forEach(({ image, file, text, port, args = [] }, at) => {
    const path = write(`${at}.conf`, text.replaceAll('PORT', String(port)));
    execFileSync(
      'docker',
      [
        'run',
        '-d',
        '--rm',
        '--network',
        'host',
        '--security-opt',
        'label=disable',
        '--name',
        names[at]!,
        '-v',
        `${path}:${file}:ro`,
        `mirror.gcr.io/library/${image}`,
        ...args,
      ],
      { stdio: 'ignore' },
    );
  });
  await Promise.all(
    proxies.map(async ({ name, port, secure }, at) => {
      const host = `localhost:${port}`;
      const origin = secure ? 'https://lab.home' : `http://${host}`;
      const visitor = new Visitor(`http://${host}`, {
        origin,
        'accept-encoding': 'gzip, br',
        ...(secure ? { 'sec-fetch-site': 'same-origin', referer: `${origin}/` } : {}),
      });
      const late = Date.now() + 15_000;
      while ((await visitor.fetch('/health').catch(() => null))?.status !== 200 && Date.now() < late)
        await new Promise((done) => setTimeout(done, 100));
      await visitor.call('login.enter', { name: 'Alex', password: PASSWORD });
      const first = performance.now();
      const stream = await Stream.open(visitor, ['items:app']);
      await stream.until((message) => message.reset);
      const opened = performance.now() - first;
      const change = performance.now();
      server.items.put(itemOf('app', `app-${at}`, { name: `via ${at}` }));
      await stream.until((message) => message.set?.some((item: { name: string }) => item.name === `via ${at}`));
      const arrived = performance.now() - change;
      await stream.until((message) => message.topic === 'pulse', 25_000);
      const socket = await new Promise((done) => {
        const cookie = [...visitor.cookies].map(([key, value]) => `${key}=${value}`).join('; ');
        new WebSocket(`ws://${host}/api/terminal`, { headers: { cookie, origin } })
          .on('unexpected-response', (_, answer) =>
            done(answer.statusCode === 404 ? 'reaches the server' : `answer ${answer.statusCode}`),
          )
          .on('error', (error) => done(error.message));
      });
      console.log(
        name.padEnd(26),
        `open ${opened.toFixed(0)} ms, change after ${arrived.toFixed(0)} ms, beat seen, websocket ${socket}`,
      );
      stream.stop();
    }),
  );
} finally {
  spawnSync('docker', ['rm', '-f', ...names], { stdio: 'ignore' });
  rmSync(folder, { recursive: true, force: true });
  await server.clean();
}
process.exit(0);
