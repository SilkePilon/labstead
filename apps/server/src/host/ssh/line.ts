import type { Duplex } from 'node:stream';
import { HostError } from '@labstead/sdk/runtime';
import type { Client, ClientChannel } from 'ssh2';
import { showPlace } from '../net/addresses.ts';
import { asSocket } from '../net/as-socket.ts';
import type { Dial } from '../net/dial.ts';
import type { Trust } from '../types.ts';
import { openClient } from './client.ts';
import type { Login } from './login.ts';
import type { RootWay } from './root.ts';

interface Member {
  ready: Promise<Client>;
  sessions: number;
  most: number;
  idle?: NodeJS.Timeout;
}
type Use<T> = (client: Client, done: (error: Error | undefined, value?: T) => void) => void;

const SESSIONS = 8;
const MEMBERS = 8;
const IDLE_MS = 120_000;
const isOpenFailure = (error: unknown) => /open failed|no free channels/i.test((error as Error).message ?? '');

export class SshLine {
  readonly login: Login;
  readonly name: string;
  rootWay: Promise<RootWay> | undefined;
  withoutSftp = false;
  #trust: Trust;
  #link: string;
  readonly #dial: Dial;
  #members: Member[] = [];
  #closing = new AbortController();

  constructor(login: Login, trust: Trust, link: string, dial: Dial) {
    this.login = login;
    this.name = showPlace(login.host, login.port);
    this.#trust = trust;
    this.#link = link;
    this.#dial = dial;
  }

  async session<T extends { on(event: 'close', run: () => void): unknown }>(
    use: Use<T>,
    signal: AbortSignal,
  ): Promise<T> {
    for (let round = 1; ; round++) {
      const member = this.#pick();
      member.sessions++;
      const leave = () => this.#leave(member);
      try {
        const value = await this.#use(member, use, signal);
        value.on('close', leave);
        return value;
      } catch (error) {
        leave();
        if (signal.aborted || !isOpenFailure(error) || round >= 3) throw error;
        member.most = Math.max(1, member.sessions);
      }
    }
  }

  exec(command: string, signal: AbortSignal, terminal?: { cols: number; rows: number }): Promise<ClientChannel> {
    const options = terminal ? { pty: { ...terminal, term: 'xterm-256color' } } : {};
    const use: Use<ClientChannel> = (client, done) =>
      client.exec(command, options, (error, channel) => {
        if (channel) noteExit(channel);
        done(error, channel);
      });
    return this.session(use, signal);
  }

  async duplex(command: string, signal: AbortSignal): Promise<Duplex> {
    const channel = await this.exec(command, signal);
    channel.stderr.resume();
    return asSocket(channel);
  }

  async forward(path: string, signal: AbortSignal): Promise<Duplex> {
    const open: Use<ClientChannel> = (client, done) => client.openssh_forwardOutStreamLocal(path, done);
    return asSocket(await this.session(open, signal));
  }

  async tunnel(host: string, port: number, signal: AbortSignal): Promise<Duplex> {
    const open: Use<ClientChannel> = (client, done) => client.forwardOut('127.0.0.1', 0, host, port, done);
    return asSocket(await this.session(open, signal));
  }

  close(): void {
    this.#closing.abort(new HostError('stopped', 'The connection was closed'));
    for (const member of this.#members.splice(0)) this.#end(member);
  }

  async #use<T>(member: Member, use: Use<T>, signal: AbortSignal): Promise<T> {
    const client = await member.ready;
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const lost = () => reject(new HostError('connect', `${this.name}: the connection was closed`));
      client.once('close', lost);
      const done = (error: Error | undefined, value?: T) => {
        client.off('close', lost);
        if (error) reject(error);
        else resolve(value as T);
      };
      try {
        use(client, done);
      } catch {
        lost();
      }
    });
  }

  #pick(): Member {
    const free = this.#members.find(({ sessions, most }) => sessions < most);
    if (free) {
      clearTimeout(free.idle);
      return free;
    }
    if (this.#members.length >= MEMBERS)
      throw new HostError('limit', `${this.name}: too many SSH sessions at the same time`);
    const member: Member = {
      ready: openClient(this.login, this.#trust, this.#link, this.#dial, this.#closing.signal),
      sessions: 0,
      most: SESSIONS,
    };
    this.#members.push(member);
    member.ready.then(
      (client) => client.on('close', () => this.#forget(member)),
      () => this.#forget(member),
    );
    return member;
  }

  #leave(member: Member): void {
    member.sessions--;
    if (member.sessions > 0) return;
    clearTimeout(member.idle);
    member.idle = setTimeout(() => this.#end(member), IDLE_MS);
    member.idle.unref();
  }

  #forget(member: Member): void {
    clearTimeout(member.idle);
    this.#members = this.#members.filter((other) => other !== member);
  }

  #end(member: Member): void {
    this.#forget(member);
    member.ready.then(
      (client) => client.end(),
      () => {},
    );
  }
}

const signals: Record<string, number> = { HUP: 1, INT: 2, QUIT: 3, ABRT: 6, KILL: 9, SEGV: 11, PIPE: 13, TERM: 15 };
const exits = new WeakMap<ClientChannel, number>();

function noteExit(channel: ClientChannel): void {
  channel.on('exit', (code: number | null, name?: string) => {
    exits.set(channel, code ?? 128 + (signals[name?.replace(/^SIG/, '') ?? ''] ?? 0));
  });
}

export const exitCode = (channel: ClientChannel): number => exits.get(channel) ?? 255;
