import { execFile, spawn } from 'node:child_process';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export interface Asked {
  method: string;
  path: string;
  query: URLSearchParams;
  json: any;
  key: 'writer' | 'reader' | undefined;
  login: string;
}
export interface Said {
  status?: number;
  json?: unknown;
  text?: string;
  headers?: Record<string, string>;
}
export interface ForgePull {
  id: number;
  repo: string;
  title: string;
  text: string;
  branch: string;
  into: string;
  state: 'open' | 'merged' | 'closed';
  created: number;
  head: string;
  commit?: string;
  version: number;
  blocked?: string;
}
export type Route = [method: string, path: RegExp, answer: (asked: Asked, ...parts: string[]) => Promise<Said> | Said];

export const keys = { writer: 'writer-key-0123456789', reader: 'reader-key-0123456789' } as const;
const env = { PATH: process.env.PATH, HOME: '/nonexistent', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
const person = {
  ...{ GIT_AUTHOR_NAME: 'Forge', GIT_AUTHOR_EMAIL: 'forge@example.com' },
  ...{ GIT_COMMITTER_NAME: 'Forge', GIT_COMMITTER_EMAIL: 'forge@example.com' },
};

export abstract class Forge {
  root = '';
  url = '';
  readonly pulls: ForgePull[] = [];
  readonly sent: string[] = [];
  readonly answers: { method: string; path: string; query: string; json: unknown; status: number; answer: unknown }[] =
    [];
  protected abstract routes: Route[];
  #server: Server | undefined;

  protected abstract repoAt(path: string): string | undefined;
  protected abstract refusal(status: number, text: string): Said;

  async start(): Promise<string> {
    this.root = await mkdtemp(join(tmpdir(), 'labstead-forge-'));
    this.#server = createServer((request, response) => {
      this.#answer(request, response).catch((error: Error) => response.writeHead(500).end(String(error.stack)));
    });
    await new Promise<void>((done) => this.#server!.listen(0, '127.0.0.1', done));
    this.url = `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
    return this.url;
  }
  async stop(): Promise<void> {
    await new Promise((done) => this.#server?.close(done));
    if (process.env.SAVE_ANSWERS)
      await writeFile(
        `${process.env.SAVE_ANSWERS}/${this.constructor.name}-${Date.now()}.json`,
        JSON.stringify(this.answers),
      );
    await rm(this.root, { recursive: true, force: true });
  }
  folder(repo: string) {
    return join(this.root, `${repo.toLowerCase().replace(/[^\w/.-]/g, '_')}.git`);
  }
  async git(repo: string, ...args: string[]): Promise<string> {
    const options = { env: { ...env, ...person }, maxBuffer: 2 ** 26 };
    return (await run('git', ['-C', this.folder(repo), ...args], options)).stdout.trim();
  }
  async plumb(repo: string, args: string[], { input = '', index }: { input?: string | Buffer; index?: string } = {}) {
    const child = spawn('git', ['-C', this.folder(repo), ...args], {
      env: { ...env, ...person, ...(index ? { GIT_INDEX_FILE: index } : {}) },
    });
    const out: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stdin.on('error', () => {});
    child.stdin.end(input);
    const code = await new Promise((done) => child.on('close', done));
    if (code) throw new Error(`git ${args[0]} ended with ${code}`);
    return Buffer.concat(out);
  }
  async create(repo: string): Promise<void> {
    await mkdir(this.folder(repo), { recursive: true });
    await this.git(repo, 'init', '--quiet', '--bare', '--initial-branch=main');
  }
  async protect(repo: string, branch: string): Promise<void> {
    const hook = join(this.folder(repo), 'hooks', 'update');
    await mkdir(join(this.folder(repo), 'hooks'), { recursive: true });
    await writeFile(
      hook,
      `#!/bin/sh\n[ "$1" = "refs/heads/${branch}" ] && echo "${branch} is protected" >&2 && exit 1\nexit 0\n`,
    );
    await chmod(hook, 0o755);
  }
  async headOf(repo: string, branch: string): Promise<string | undefined> {
    return (
      (await this.git(repo, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`).catch(() => '')) || undefined
    );
  }
  async log(repo: string, ref: string, limit: number) {
    const text = await this.git(repo, 'log', `-n${limit}`, '--format=%H%x1f%P%x1f%ct%x1f%an%x1f%ae%x1f%s', ref).catch(
      () => '',
    );
    return text
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [id, parents, time, name, email, title] = line.split('\x1f') as [
          string,
          string,
          string,
          string,
          string,
          string,
        ];
        return { id, parents: parents.split(' ').filter(Boolean), time: Number(time) * 1000, name, email, title };
      });
  }
  async open(pull: Pick<ForgePull, 'repo' | 'title' | 'text' | 'branch' | 'into'>): Promise<ForgePull | undefined> {
    const head = await this.headOf(pull.repo, pull.branch);
    if (!head || !(await this.headOf(pull.repo, pull.into))) return undefined;
    const made: ForgePull = {
      ...pull,
      head,
      id: this.pulls.length + 1,
      state: 'open',
      created: Date.now(),
      version: 0,
    };
    this.pulls.push(made);
    return made;
  }
  pull(repo: string, id: string | number): ForgePull | undefined {
    return this.pulls.find((one) => one.repo === repo && one.id === Number(id));
  }
  async merged({ repo, branch, into }: ForgePull): Promise<string | undefined> {
    try {
      return (await this.git(repo, 'merge-tree', '--write-tree', into, branch)).split('\n')[0];
    } catch {
      return undefined;
    }
  }
  async merge(pull: ForgePull, drop: boolean): Promise<boolean> {
    const tree = await this.merged(pull);
    if (!tree) return false;
    const parents = await Promise.all([pull.into, pull.branch].map((one) => this.headOf(pull.repo, one)));
    const args = parents.flatMap((one) => ['-p', one!]);
    pull.commit = await this.git(pull.repo, 'commit-tree', tree, ...args, '-m', `Merge ${pull.title}`);
    await this.git(pull.repo, 'update-ref', `refs/heads/${pull.into}`, pull.commit);
    pull.state = 'merged';
    pull.version++;
    if (drop) await this.drop(pull.repo, pull.branch);
    return true;
  }
  async drop(repo: string, branch: string): Promise<void> {
    await this.git(repo, 'update-ref', '-d', `refs/heads/${branch}`);
  }

  #keyOf({ headers: { authorization = '' } }: IncomingMessage): { key: Asked['key']; login: string } {
    const [kind, value = ''] = authorization.split(' ');
    const login = kind === 'Basic' ? Buffer.from(value, 'base64').toString() : authorization;
    const secret = kind === 'Basic' ? login.slice(login.indexOf(':') + 1) : value;
    return { login, key: secret === keys.writer ? 'writer' : secret === keys.reader ? 'reader' : undefined };
  }

  async #answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', this.url);
    const chunks: Buffer[] = [];
    for await (const chunk of request as AsyncIterable<Buffer>) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const { key, login } = this.#keyOf(request);
    const service = /^(.*?)(\/info\/refs|\/git-(?:upload|receive)-pack)$/.exec(url.pathname);
    if (service) return this.#serve(request, response, { url, body, key, service });
    const method = request.method ?? 'GET';
    const json = body.length ? JSON.parse(body.toString()) : undefined;
    this.sent.push(`${method} ${url.pathname}`);
    const say = async (): Promise<Said> => {
      for (const [wanted, path, answer] of this.routes) {
        const found = wanted === method && path.exec(url.pathname);
        if (found)
          return answer(
            { method, path: url.pathname, query: url.searchParams, json, key, login },
            ...found.slice(1).map(decodeURIComponent),
          );
      }
      return this.refusal(404, `There is no ${method} ${url.pathname}`);
    };
    const said = await say();
    const { status = 200, text, headers } = said;
    this.answers.push({ method, path: url.pathname, query: url.search, json, status, answer: said.json });
    const content = text ?? (said.json === undefined ? '' : JSON.stringify(said.json));
    response
      .writeHead(status, { 'content-type': text === undefined ? 'application/json' : 'text/html', ...headers })
      .end(content);
  }

  async #serve(
    request: IncomingMessage,
    response: ServerResponse,
    { url, body, key, service }: { url: URL; body: Buffer; key: Asked['key']; service: RegExpExecArray },
  ): Promise<void> {
    if (!key) return void response.writeHead(401, { 'www-authenticate': 'Basic realm="Forge"' }).end();
    const repo = this.repoAt(decodeURIComponent(service[1]!));
    const known = repo && (await this.git(repo, 'rev-parse', '--git-dir').catch(() => undefined));
    if (!repo || !known) return void response.writeHead(404).end('not found');
    const writes = url.pathname.endsWith('/git-receive-pack') || url.searchParams.get('service') === 'git-receive-pack';
    if (writes && key !== 'writer') return void response.writeHead(403).end('denied');
    const child = spawn('git', ['-c', 'http.receivepack=true', 'http-backend'], {
      env: {
        ...env,
        GIT_HTTP_EXPORT_ALL: '1',
        GIT_PROJECT_ROOT: this.folder(repo),
        PATH_INFO: service[2],
        QUERY_STRING: url.search.slice(1),
        REQUEST_METHOD: request.method,
        REMOTE_USER: key,
        CONTENT_TYPE: request.headers['content-type'] ?? '',
        CONTENT_LENGTH: String(body.length),
        HTTP_CONTENT_ENCODING: String(request.headers['content-encoding'] ?? ''),
        GIT_PROTOCOL: String(request.headers['git-protocol'] ?? ''),
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'http.receivepack',
        GIT_CONFIG_VALUE_0: 'true',
      },
    });
    const out: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stdin.on('error', () => {});
    child.stdin.end(body);
    await new Promise((done) => child.on('close', done));
    const all = Buffer.concat(out);
    const end = all.indexOf('\r\n\r\n');
    const headers = Object.fromEntries(
      all
        .subarray(0, end)
        .toString()
        .split('\r\n')
        .map((line) => line.split(/:\s*/, 2) as [string, string]),
    );
    const { Status: status = '200', ...rest } = headers;
    response.writeHead(Number.parseInt(status, 10), rest).end(all.subarray(end + 4));
  }
}
