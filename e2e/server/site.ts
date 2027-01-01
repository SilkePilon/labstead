import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { type AddressInfo, createServer as createPort } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PASSWORD, Stream, Visitor } from '../../apps/server/test/kit/server.ts';

const launch = resolve(import.meta.dirname, 'launch.ts');

const freePort = async () => {
  const server = createPort();
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  await new Promise((done) => server.close(done));
  return port;
};

export interface Told {
  title: string;
  text: string;
  tone: string;
  link?: string;
  at: number;
}
type Entry = { id: string } & Record<string, unknown>;
export class View {
  private readonly stream: Stream;
  private readonly lists = new Map<string, Map<string, Entry>>();
  private read = 0;

  constructor(stream: Stream) {
    this.stream = stream;
  }
  list(topic: string): Entry[] {
    for (; this.read < this.stream.messages.length; this.read++) {
      const message = this.stream.messages[this.read] as {
        topic: string;
        reset?: boolean;
        set?: Entry[];
        gone?: string[];
      };
      const list = this.lists.get(message.topic) ?? new Map<string, Entry>();
      this.lists.set(message.topic, list);
      if (message.reset) list.clear();
      for (const entry of message.set ?? []) list.set(entry.id, entry);
      for (const id of message.gone ?? []) list.delete(id);
    }
    return [...(this.lists.get(topic)?.values() ?? [])];
  }
  stop() {
    this.stream.stop();
  }
}

export class Site {
  readonly folder = mkdtempSync(join(tmpdir(), 'labstead-chain-'));
  readonly messages: Told[] = [];
  log = '';
  port = 0;
  owner!: Visitor;
  lost: string | null = null;
  private child: ChildProcess | undefined;
  private readonly docker: string;
  private readonly inbox = createServer((request, response) => {
    let body = '';
    request.on('data', (part) => {
      body += part;
    });
    request.on('end', () => {
      if (body) this.messages.push({ ...JSON.parse(body), at: Date.now() });
      response.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    });
  });

  constructor(docker: string) {
    this.docker = docker;
  }

  async open() {
    await new Promise<void>((done) => this.inbox.listen(0, '127.0.0.1', done));
    const plugin = join(this.folder, 'plugins/inbox');
    mkdirSync(plugin, { recursive: true });
    writeFileSync(join(plugin, 'plugin.ts'), inboxPlugin);
    this.port = await freePort();
    await this.start();
    const { ticket } = await this.visitor().call('login.claim', {
      name: 'Alex',
      timeZone: 'Europe/Amsterdam',
      language: 'en',
    });
    this.owner = this.visitor();
    await this.owner.call('login.password', { ticket, password: PASSWORD });
  }
  async connect() {
    await this.owner.call('plugins.turn', { id: 'docker', on: true });
    await this.owner.call('connections.save', { plugin: 'inbox', fields: { address: this.inboxAddress } });
    await this.owner.call('settings.save', { alerts: { channels: ['inbox'] } });
    const view = await this.look(['connections']);
    await this.until('both connections', () =>
      ['docker', 'inbox'].every((id) =>
        view.list('connections').some(({ plugin, state }) => plugin === id && state === 'connected'),
      ),
    );
    view.stop();
  }
  async look(topics: string[]) {
    return new View(await Stream.open(this.owner, topics));
  }
  async until<T>(what: string, find: () => T | undefined | false, ms = 30_000): Promise<T> {
    const late = Date.now() + ms;
    for (;;) {
      if (this.lost) throw new Error(this.lost);
      const found = find();
      if (found) return found;
      if (Date.now() > late) throw new Error(`There was no ${what} after ${ms / 1000} s`);
      await new Promise((done) => setTimeout(done, 200));
    }
  }
  private get inboxAddress() {
    return `http://127.0.0.1:${(this.inbox.address() as AddressInfo).port}`;
  }
  visitor() {
    return new Visitor(`http://127.0.0.1:${this.port}`, { host: `localhost:${this.port}` });
  }
  async start() {
    this.child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', launch], {
      env: {
        PATH: process.env.PATH,
        HOME: this.folder,
        DOCKER_HOST: this.docker,
        LABSTEAD_HOST: '127.0.0.1',
        LABSTEAD_PORT: String(this.port),
        LABSTEAD_DATA: this.folder,
        LABSTEAD_LOG: 'debug',
        LABSTEAD_OFFLINE: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    for (const stream of [this.child.stdout!, this.child.stderr!])
      stream.on('data', (part) => {
        this.log += part;
      });
    const { child } = this;
    child.on('exit', (code, signal) => {
      if (this.child === child) this.lost = `The server ended by itself (${signal ?? code}):\n${this.log.slice(-1500)}`;
    });
    const late = Date.now() + 30_000;
    for (;;) {
      if (this.child.exitCode !== null) throw new Error(`The server did not start:\n${this.log.slice(-3000)}`);
      if (
        await fetch(`http://127.0.0.1:${this.port}/health`).then(
          (answer) => answer.ok,
          () => false,
        )
      )
        return;
      if (Date.now() > late) throw new Error(`The server does not answer:\n${this.log.slice(-3000)}`);
      await new Promise((done) => setTimeout(done, 100));
    }
  }
  async stop(signal: 'SIGTERM' | 'SIGKILL' = 'SIGTERM') {
    const { child } = this;
    this.child = undefined;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const ended = once(child, 'exit');
    child.kill(signal);
    await ended;
  }
  async close() {
    await this.stop();
    this.inbox.closeAllConnections();
    await new Promise((done) => this.inbox.close(done));
    rmSync(this.folder, { recursive: true, force: true });
  }
}

const inboxPlugin = `import { definePlugin } from '@labstead/sdk';

export default definePlugin({
  id: 'inbox',
  name: 'Inbox',
  what: 'Keeps the messages of a test',
  about: 'Sends every message to the test that started the site.',
  group: 'Notifications',
  connect: {
    fields: { address: { type: 'address', label: 'Address' } },
    test: async (lab) => {
      await lab.get('/');
    },
  },
  notifier: {
    send: async (lab, message) => {
      await lab.post('/', message);
    },
  },
});
`;
