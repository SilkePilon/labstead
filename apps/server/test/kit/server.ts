import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request as send } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { CallInput, CallName, CallOutput, LiveMessage } from '@labstead/protocol';
import { type Config, readConfig } from '../../src/config.ts';
import { type ModuleMaker, type PartList, type Running, start } from '../../src/start.ts';
import { type TestItems, testParts } from './parts.ts';

export const PASSWORD = 'correct horse battery';
const html = `<!doctype html><html><head><script id="boot" type="application/json">{}</script><script src="/_next/static/a.js"></script></head><body><script>self.x=1</script></body></html>`;

interface Ask {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}
const ask = (url: string, { method = 'GET', headers, body, signal }: Ask) =>
  new Promise<Response>((done, fail) => {
    const sent = send(url, { method, headers, ...(signal ? { signal } : {}), agent: false }, (answer) => {
      const found = new Headers();
      for (let at = 0; at < answer.rawHeaders.length; at += 2)
        found.append(answer.rawHeaders[at]!, answer.rawHeaders[at + 1]!);
      const empty = [204, 304].includes(answer.statusCode!);
      done(
        new Response(empty ? null : (Readable.toWeb(answer) as ReadableStream), {
          status: answer.statusCode!,
          headers: found,
        }),
      );
    });
    sent.on('error', fail);
    sent.end(body);
  });

export class Visitor {
  readonly base: string;
  readonly headers: Record<string, string>;
  cookies = new Map<string, string>();

  constructor(base: string, headers: Record<string, string> = {}) {
    this.base = base;
    this.headers = headers;
  }
  async fetch(path: string, init: Ask = {}) {
    const headers: Record<string, string> = { ...this.headers, ...init.headers };
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    const response = await ask(this.base + path, { ...init, headers });
    for (const cookie of response.headers.getSetCookie()) {
      const [, name = '', value = ''] = /^([^=]+)=([^;]*)/.exec(cookie)!;
      if (!value || /max-age=0/i.test(cookie)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return response;
  }
  post(path: string, body: unknown, headers: Record<string, string> = {}) {
    return this.fetch(path, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', ...headers },
    });
  }
  async call<N extends CallName>(name: N, input: CallInput<N>): Promise<CallOutput<N>> {
    const response = await this.post(`/api/call/${name}`, input);
    const answer = (await response.json()) as { message: string };
    if (!response.ok) throw Object.assign(new Error(answer.message), { status: response.status, answer });
    return answer as CallOutput<N>;
  }
  async boot() {
    return (await (await this.fetch('/api/boot')).json()) as any;
  }
}
export class Stream {
  readonly messages: LiveMessage[] = [];
  client = '';
  ended = false;
  bytes = 0;
  private readonly stopper = new AbortController();
  private wake = () => {};

  static async open(visitor: Visitor, topics: string[] = []) {
    const stream = new Stream();
    const response = await visitor.fetch(`/api/live?topics=${topics.join(',')}`, { signal: stream.stopper.signal });
    if (!response.ok) throw Object.assign(new Error('refused'), { status: response.status });
    void stream.read(response);
    await stream.until((message) => message.topic === 'hello');
    return Object.assign(stream, { response });
  }
  private async read(response: Response) {
    const decoder = new TextDecoder();
    let rest = '';
    try {
      for await (const chunk of response.body!) {
        this.bytes += chunk.length;
        const parts = (rest + decoder.decode(chunk, { stream: true })).split('\n\n');
        rest = parts.pop()!;
        for (const part of parts) {
          const data = /^data: (.*)$/m.exec(part)?.[1];
          if (!data) continue;
          const message = JSON.parse(data) as LiveMessage;
          if (message.topic === 'hello') this.client = (message as { client: string }).client;
          this.messages.push(message);
          this.wake();
        }
      }
    } catch {
      this.ended = true;
    }
    this.ended = true;
    this.wake();
  }
  async until(fits: (message: any) => boolean, ms = 3000): Promise<any> {
    const late = Date.now() + ms;
    for (;;) {
      const found = this.messages.find(fits);
      if (found) return found;
      if (Date.now() > late) throw new Error(`No such message, got ${JSON.stringify(this.messages).slice(0, 600)}`);
      await new Promise<void>((done) => {
        this.wake = done;
        setTimeout(done, 50);
      });
    }
  }
  async close(ms = 3000) {
    const late = Date.now() + ms;
    while (!this.ended && Date.now() < late) await new Promise((done) => setTimeout(done, 20));
    return this.ended;
  }
  stop() {
    this.stopper.abort();
  }
}

export interface TestServer extends Running {
  base: string;
  config: Config;
  lines: string[];
  items: TestItems;
  visitor(headers?: Record<string, string>): Visitor;
  owner(name?: string): Promise<Visitor>;
  join(owner: Visitor, name: string, level: string, apps?: string[] | null): Promise<Visitor & { id: string }>;
  clean(): Promise<void>;
}
export const folder = () => mkdtempSync(join(tmpdir(), 'labstead-test-'));
export const startTest = async (
  env: Record<string, string> = {},
  more: { data?: string; parts?: PartList; modules?: ModuleMaker[] } = {},
): Promise<TestServer> => {
  const root = folder();
  const site = join(root, 'site');
  mkdirSync(join(site, '_next/static'), { recursive: true });
  writeFileSync(join(site, 'index.html'), html);
  writeFileSync(join(site, '_next/static/a.js'), `const a = ${JSON.stringify('x'.repeat(5000))};`);
  const config = readConfig({
    LABSTEAD_HOST: '127.0.0.1',
    LABSTEAD_PORT: '0',
    LABSTEAD_DATA: more.data ?? join(root, 'data'),
    LABSTEAD_SITE: site,
    LABSTEAD_OFFLINE: '1',
    LABSTEAD_LOG: 'debug',
    ...env,
  });
  const lines: string[] = [];
  let items!: TestItems;
  const running = await start(config, more.parts ?? testParts((made) => (items = made)), more.modules ?? [], (line) =>
    lines.push(line),
  );
  const base = `http://localhost:${running.port}`;
  const visitor = (headers?: Record<string, string>) =>
    new Visitor(`http://127.0.0.1:${running.port}`, { host: `localhost:${running.port}`, ...headers });
  const server: TestServer = {
    ...running,
    base,
    config,
    lines,
    items,
    visitor,
    async owner(name = 'Alex') {
      const owner = visitor();
      const { ticket } = await owner.call('login.claim', { name, timeZone: 'Europe/Amsterdam', language: 'nl' });
      await owner.call('login.password', { ticket, password: PASSWORD });
      return owner;
    },
    async join(owner, name, level, apps = null) {
      const { link, account } = await owner.call('access.invite', { name, level, apps });
      const guest = visitor();
      await guest.call('login.password', { ticket: link.split('/').pop()!, password: PASSWORD });
      return Object.assign(guest, { id: account.id });
    },
    async clean() {
      await running.stop();
      rmSync(root, { recursive: true, force: true });
    },
  };
  return server;
};
