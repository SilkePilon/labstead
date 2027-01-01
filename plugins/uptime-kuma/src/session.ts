import { HostError, type Socket } from '@labstead/sdk';
import type { KumaLab } from './options.ts';

type Event = (name: string, parts: unknown[]) => void;
interface Waiting {
  done(value: unknown): void;
  failed(error: unknown): void;
}
export interface Reply {
  ok?: boolean;
  msg?: string;
  tokenRequired?: boolean;
}

const PATH = '/socket.io/?EIO=4&transport=websocket';
const OPENED = '0';
const PING = '2';
const PONG = '3';
const CONNECT = '40';
const EVENT = '42';
const ANSWER = /^43(\d+)(.*)$/s;
const closed = () => new HostError('connect', 'Uptime Kuma closed the connection');

export class Session {
  readonly #socket: Socket;
  readonly #waiting = new Map<number, Waiting>();
  readonly #onEvent: Event;
  readonly #greeted = Promise.withResolvers<void>();
  readonly ended: Promise<void>;
  #next = 0;
  open = true;

  constructor(socket: Socket, onEvent: Event) {
    this.#socket = socket;
    this.#onEvent = onEvent;
    this.#greeted.promise.catch(() => undefined);
    this.ended = this.#read();
  }

  get greeted(): Promise<void> {
    return this.#greeted.promise;
  }

  async #read(): Promise<void> {
    let why: unknown = closed();
    try {
      for await (const part of this.#socket) await this.#take(String(part));
    } catch (error) {
      why = error;
    } finally {
      this.open = false;
      this.#greeted.reject(why);
      for (const { failed } of this.#waiting.values()) failed(why);
      this.#waiting.clear();
    }
  }

  async #take(text: string): Promise<void> {
    if (text === PING) return this.#socket.send(PONG);
    if (text.startsWith(OPENED)) return this.#socket.send(CONNECT);
    const answer = text.match(ANSWER);
    if (answer) {
      const id = Number(answer[1]);
      this.#waiting.get(id)?.done(JSON.parse(answer[2]!)[0]);
      this.#waiting.delete(id);
    } else if (text.startsWith(EVENT)) {
      const [name, ...parts] = JSON.parse(text.slice(EVENT.length)) as [string, ...unknown[]];
      if (name === 'info') this.#greeted.resolve();
      this.#onEvent(name, parts);
    }
  }

  async call<T = Reply>(name: string, ...parts: unknown[]): Promise<T> {
    if (!this.open) throw closed();
    const id = this.#next++;
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    this.#waiting.set(id, { done: resolve, failed: reject });
    await this.#socket.send(`${EVENT}${id}${JSON.stringify([name, ...parts])}`);
    return (await promise) as T;
  }

  close(): void {
    this.open = false;
    this.#socket.close();
  }
}

function explain({ tokenRequired, msg }: Reply): HostError {
  if (tokenRequired)
    return new HostError('login', 'This user signs in with two factors. Use an API key or a status page instead');
  if (/too (many|frequent)/i.test(msg ?? ''))
    return new HostError('limit', 'Too many sign-ins. It works again in a minute');
  return new HostError('login', 'The user or the password is wrong');
}

export async function signIn(lab: KumaLab, onEvent: Event): Promise<Session> {
  const session = new Session(await lab.socket(PATH), onEvent);
  try {
    await session.greeted;
    const answer = await session.call('login', {
      username: lab.config.user,
      password: lab.secret('password'),
      token: '',
    });
    if (!answer.ok) throw explain(answer);
    return session;
  } catch (error) {
    session.close();
    throw error;
  }
}
