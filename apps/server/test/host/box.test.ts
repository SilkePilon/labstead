import { join } from 'node:path';
import { type Boxes, createBoxes, type Value } from '@labstead/sandbox';
import { build } from 'esbuild';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { HostContext } from '../../src/host/index.ts';
import { noCallbacks, serve, Typing, take, text, useHost } from './setup.ts';

const plugin = `
import { HttpError, HostError } from '@labstead/sdk';
export default {
  id: 'pool',
  connect: {
    session: async (lab) => ({ headers: { 'x-token': await lab.post('/login', { key: lab.secret('key') }) } }),
  },
  collect: {
    water: { every: '30s', run: async (lab) => {
      const { water } = await lab.get('/status');
      lab.publish({ pool: [{ id: 'one', water }] });
      lab.step('half', 0.5);
      return { config: lab.config, settings: lab.settings, secret: lab.secret('key'), name: lab.connection.name };
    } },
    missing: { every: '30s', run: async (lab) => {
      try { await lab.get('/missing'); } catch (error) {
        return [error instanceof HttpError, error instanceof HostError, error.status, error.code, error.text];
      }
    } },
    fails: { every: '30s', run: (lab) => lab.get('http://192.0.2.1/') },
    helpers: { every: '30s', run: async (lab) => [
      await lab.hash('sha256', 'a'),
      await lab.yaml.edit('a: 1 # x\\n', [{ path: ['a'], value: 2 }]),
      await lab.yaml.parse('a: [1]'),
      await lab.keep.get('nothing') === undefined,
      (await lab.run('mini', 'ls')).out,
    ] },
    lines: { every: '30s', run: async (lab) => {
      const answer = await lab.fetch('/lines');
      const lines = [];
      for await (const line of answer.lines()) { lines.push(line); if (lines.length === 3) break; }
      const again = await (await lab.fetch('/status')).json();
      return [lines, again];
    } },
    abort: { every: '30s', run: async (lab) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new Error('enough')), 50);
      try { await lab.get('/slow', { signal: controller.signal }); } catch (error) { return error.message; }
    } },
  },
  logs: { on: ['app'], read: async function* (lab, { item }) {
    const answer = await lab.fetch('/lines');
    for await (const line of answer.lines()) yield { text: item.name + ' ' + line };
  } },
  terminal: { on: ['app'], open: (lab, { cols, rows }) => lab.tcp(lab.config.shell).then((pipe) => ({
    ...pipe, [Symbol.asyncIterator]: () => pipe[Symbol.asyncIterator](), resize: (c, r) => pipe.send('size ' + c + 'x' + r + ';'),
  })) },
};`;

let code = '';
let boxes: Boxes;
let running: { call: ReturnType<typeof useHost>['host']['call']; context: HostContext } | undefined;
const failures: unknown[] = [];

beforeAll(async () => {
  const made = await build({
    stdin: {
      contents: `import { prepare } from '@labstead/sdk/runtime';\nimport plugin from 'plugin';\nexport default prepare(plugin);`,
      resolveDir: join(import.meta.dirname, '../..'),
    },
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2023',
    platform: 'neutral',
    plugins: [
      {
        name: 'plugin',
        setup({ onResolve, onLoad }) {
          onResolve({ filter: /^plugin$/ }, () => ({ path: 'plugin', namespace: 'own' }));
          onLoad({ filter: /.*/, namespace: 'own' }, () => ({
            contents: plugin,
            resolveDir: join(import.meta.dirname, '../..'),
          }));
        },
      },
    ],
  });
  code = made.outputFiles[0]!.text;
  boxes = createBoxes({
    onHostCall: (call) => running!.call(call, running!.context),
    onLog: (line) => void failures.push(line.text),
  });
});
afterAll(() => boxes.close());

test('a plugin reaches everything through lab', async () => {
  let logins = 0;
  const web = await serve((request, response) => {
    if (request.url === '/login') return void response.end(`token-${++logins}`);
    if (request.headers['x-token'] !== 'token-1') return void response.writeHead(401).end();
    if (request.url === '/status')
      return void response.setHeader('content-type', 'application/json').end('{"water":21.5}');
    if (request.url === '/lines') return void response.write('één\r\ntwo\nthree\nfour');
    if (request.url === '/slow') return;
    response.writeHead(404).end('{"message":"no such thing"}');
  });
  const shell = await import('./setup.ts').then(({ serveTcp }) => serveTcp((socket) => socket.pipe(socket)));
  const published: unknown[] = [];
  const fields = { address: web.address, key: 'a-very-secret-key', shell: `127.0.0.1:${shell.port}` };
  const box = await boxes.open({ plugin: 'pool', code });
  const start = { connection: { id: 'one', name: 'Pool' }, config: { shell: fields.shell }, settings: { a: 1 } };
  const ready = useHost({
    link: {
      address: web.address,
      fields,
      openSession: async () => {
        const open = running!;
        running = { ...open, context: { ...open.context, opening: true } };
        try {
          return (await box.call(['connect', 'session'], [start])) as object;
        } finally {
          running = open;
        }
      },
    },
    fields,
    secrets: ['key'],
    reach: ['{shell}'],
    callbacks: {
      ...noCallbacks,
      publish: (items) => void published.push(items),
      step: (said, done) => void published.push([said, done]),
      keep: { ...noCallbacks.keep, get: async () => undefined },
      run: async (target, command) => ({ code: 0, out: `${target} ${command}`, err: '' }),
    },
  });
  running = { call: ready.host.call.bind(ready.host), context: ready.context };
  const collect = (name: string) => box.call(['collect', name, 'run'], [start]);

  expect(await collect('water')).toEqual({
    config: start.config,
    settings: start.settings,
    secret: expect.stringMatching(/^PLSECRET/),
    name: 'Pool',
  });
  expect(published).toEqual([{ pool: [{ id: 'one', water: 21.5 }] }, ['half', 0.5]]);
  expect(logins).toBe(1);
  expect(await collect('missing')).toEqual([true, true, 404, 'missing', '{"message":"no such thing"}']);
  await expect(collect('fails')).rejects.toMatchObject({ name: 'HostError', code: 'blocked' });
  expect(await collect('helpers')).toEqual([
    expect.stringMatching(/^ca978112/),
    'a: 2 # x\n',
    { a: [1] },
    true,
    'mini ls',
  ]);
  expect(await collect('lines')).toEqual([['één', 'two', 'three'], { water: 21.5 }]);
  expect(await collect('abort')).toBe('enough');

  const logs = await box.call(['logs', 'read'], [start, { item: { name: 'app' }, query: {} }]);
  expect(await take(logs, 2)).toEqual([{ text: 'app één' }, { text: 'app two' }]);

  const typing = new Typing();
  const output = await box.call(
    ['terminal', 'open'],
    [start, { item: {}, cols: 80, rows: 24 }, typing as unknown as Value],
  );
  typing.type('hi;', { cols: 100, rows: 30 });
  setTimeout(() => typing.end(), 100);
  expect(text(await take(output))).toBe('hi;size 100x30;');
  await new Promise((go) => setTimeout(go, 100));
  expect(shell.sockets.size).toBe(0);
  expect(failures).toEqual([]);
  box.close();
}, 20_000);
