import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PASSWORD, Stream, Visitor } from '../../apps/server/test/kit/server.ts';
import type { CallInput, Past, Tracked, Waiting } from '../../packages/protocol/src/index.ts';
import { View } from '../server/site.ts';
import { readLab } from './lab.ts';
import { CERTIFICATE, REGISTRY } from './registry.ts';

const launch = resolve(import.meta.dirname, 'launch.ts');
const NOWHERE = 'unix:///nonexistent/docker.sock';
const freePort = async () => {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  await new Promise((done) => server.close(done));
  return port;
};

export interface SiteOptions {
  plugins: string[];
  hosts?: string[];
  verify?: number;
}
export class UpdatesSite {
  readonly folder = mkdtempSync(join(tmpdir(), 'labstead-updates-e2e-'));
  owner!: Visitor;
  view!: View;
  log = '';
  private port = 0;
  private child: ChildProcess | undefined;
  private readonly options: SiteOptions;

  constructor(options: SiteOptions) {
    this.options = options;
  }
  async open() {
    this.port = await freePort();
    await this.start();
    const visitor = () => new Visitor(`http://127.0.0.1:${this.port}`, { host: `localhost:${this.port}` });
    const { ticket } = await visitor().call('login.claim', {
      name: 'Alex',
      timeZone: 'Europe/Amsterdam',
      language: 'en',
    });
    this.owner = visitor();
    await this.owner.call('login.password', { ticket, password: PASSWORD });
    await this.watch();
  }
  private async watch() {
    this.view = new View(
      await Stream.open(this.owner, [
        'waiting',
        'connections',
        'items:app',
        'items:part',
        'items:update',
        'items:machine',
        'tasks',
      ]),
    );
  }
  async connect(plugin: string, fields: Record<string, string>, name?: string) {
    await this.owner.call('plugins.turn', { id: plugin, on: true });
    const made = await this.owner.call('connections.save', { plugin, fields, ...(name && { name }) });
    await this.until(`connection of ${plugin}`, () =>
      this.view.list('connections').find(({ id, state }) => id === made.id && state === 'connected'),
    );
    return made.id;
  }
  connected = (plugin: string) =>
    this.until(`connection of ${plugin}`, () =>
      this.view.list('connections').some((one) => one.plugin === plugin && one.state === 'connected'),
    );
  async until<T>(
    what: string,
    find: () => T | undefined | false | Promise<T | undefined | false>,
    ms = 60_000,
  ): Promise<T> {
    const late = Date.now() + ms;
    for (;;) {
      if (this.child?.exitCode !== null && this.child)
        throw new Error(`The server ended by itself:\n${this.log.slice(-2500)}`);
      const found = await find();
      if (found) return found;
      if (Date.now() > late)
        throw new Error(`There was no ${what} after ${ms / 1000} s.\n${this.explain()}\n${this.log.slice(-2500)}`);
      await new Promise((done) => setTimeout(done, 200));
    }
  }
  private explain() {
    const short = (this.view?.list('waiting') as unknown as Waiting[] | undefined)?.map(
      ({ id, state, verdict, problem, steps }) =>
        `${id}: ${state}, ${verdict}, ${problem ?? ''} ${steps.map(({ name, state: is }) => `${name} ${is}`).join(', ')}`,
    );
    return (short ?? []).slice(0, 25).join('\n');
  }
  waiting = (id: string) => (this.view.list('waiting') as unknown as Waiting[]).find((one) => one.id === id);
  offer = (id: string, available?: string, ms = 90_000) =>
    this.until(
      `update of ${id}`,
      async () => {
        const found = this.waiting(id);
        if (
          found &&
          (!available || found.available === available) &&
          (found.files.length || found.grade !== 'ok' || found.verdict)
        )
          return found;
        await new Promise((done) => setTimeout(done, 300));
        return undefined;
      },
      ms,
    );
  check = (id: string) => this.owner.call('updates.check', { id });
  install = (input: CallInput<'updates.install'>) => this.owner.call('updates.install', input);
  past = async (id: string) =>
    ((await this.owner.call('updates.past', { limit: 50 })) as Past[]).filter(({ target }) => target.id === id);
  tracked = async (id: string) =>
    ((await this.owner.call('updates.tracked', {})) as Tracked[]).find((one) => one.id === id);
  ended = (id: string, count = 1, ms = 180_000) =>
    this.until(
      `end of the update of ${id}`,
      async () => {
        const list = await this.past(id);
        return list.length >= count && list;
      },
      ms,
    );
  private async start() {
    const { plugins, hosts = [], verify } = this.options;
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', launch], {
      env: {
        PATH: process.env.PATH,
        HOME: this.folder,
        DOCKER_HOST: plugins.includes('docker') ? readLab().docker!.api.tcp : NOWHERE,
        LABSTEAD_HOST: '127.0.0.1',
        LABSTEAD_PORT: String(this.port),
        LABSTEAD_DATA: this.folder,
        LABSTEAD_LOG: process.env.UPDATES_LOG ?? 'info',
        LABSTEAD_LOGOS: 'off',
        NODE_EXTRA_CA_CERTS: CERTIFICATE,
        UPDATES_PLUGINS: plugins.join(','),
        UPDATES_REGISTRY: REGISTRY.replace(/:\d+$/, ''),
        UPDATES_HOSTS: [REGISTRY, ...hosts].join(','),
        ...(verify && { UPDATES_VERIFY: String(verify) }),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.child = child;
    for (const stream of [child.stdout!, child.stderr!])
      stream.on('data', (part) => {
        this.log += part;
        if (process.env.UPDATES_KEEP_LOG) appendFileSync(process.env.UPDATES_KEEP_LOG, part);
      });
    const late = Date.now() + 60_000;
    while (!(await fetch(`http://127.0.0.1:${this.port}/health`).catch(() => undefined))?.ok) {
      if (child.exitCode !== null || Date.now() > late)
        throw new Error(`The server did not start:\n${this.log.slice(-3000)}`);
      await new Promise((done) => setTimeout(done, 100));
    }
  }
  async stop(signal: 'SIGTERM' | 'SIGKILL' = 'SIGTERM') {
    const { child } = this;
    this.child = undefined;
    this.view?.stop();
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const ended = once(child, 'exit');
    child.kill(signal);
    await ended;
  }
  async again() {
    await this.start();
    await this.watch();
  }
  async close() {
    await this.stop();
    rmSync(this.folder, { recursive: true, force: true });
  }
}
