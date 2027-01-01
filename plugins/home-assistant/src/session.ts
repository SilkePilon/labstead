import { HostError, type Socket } from '@labstead/sdk';
import type { HomeLab } from './options.ts';

interface Message {
  id?: number;
  type: string;
  ha_version?: string;
  message?: string;
  success?: boolean;
  result?: unknown;
  error?: { code: string; message: string };
  event?: unknown;
}
interface Waiting {
  done(value: unknown): void;
  failed(error: unknown): void;
}

const OLDEST = [2023, 3];
const GONE = 'Home Assistant closed the connection';
const codes = { unauthorized: 'denied', not_found: 'missing', unknown_command: 'missing' } as const;

export const isSince = (version: string, [year, month]: number[] = OLDEST) => {
  const [y = 0, m = 0] = version.split('.').map(Number);
  return y > year! || (y === year && m >= month!);
};

function explain({ code, message }: { code: string; message: string }): HostError {
  const known = codes[code as keyof typeof codes];
  if (known === 'denied') return new HostError('denied', 'The user of this access token is not an administrator');
  return new HostError(known ?? 'service', message || 'Home Assistant refused');
}

export class Session {
  readonly #socket: Socket;
  readonly #waiting = new Map<number, Waiting>();
  readonly #listening = new Map<number, (event: unknown) => void>();
  readonly #greeted: Promise<string>;
  readonly ended: Promise<void>;
  #greet!: Waiting;
  #next = 0;
  open = true;

  constructor(socket: Socket) {
    this.#socket = socket;
    this.#greeted = new Promise((done, failed) => {
      this.#greet = { done: done as (value: unknown) => void, failed };
    });
    this.ended = this.#read();
  }

  async #read(): Promise<void> {
    let why: unknown = new HostError('connect', GONE);
    try {
      for await (const part of this.#socket) {
        const text = typeof part === 'string' ? part : new TextDecoder().decode(part);
        const found = JSON.parse(text) as Message | Message[];
        for (const message of Array.isArray(found) ? found : [found]) this.#take(message);
      }
    } catch (error) {
      why = error;
    } finally {
      this.open = false;
      this.#greet.failed(why);
      for (const { failed } of this.#waiting.values()) failed(why);
      this.#waiting.clear();
    }
  }

  #take({ id = 0, type, success, result, error, event, ha_version }: Message): void {
    if (type === 'auth_ok') this.#greet.done(ha_version ?? '');
    if (type === 'auth_invalid') this.#greet.failed(new HostError('login', 'The access token is wrong or was deleted'));
    if (type === 'event') this.#listening.get(id)?.(event);
    if (type !== 'result' && type !== 'pong') return;
    const waiting = this.#waiting.get(id);
    this.#waiting.delete(id);
    if (error || success === false) waiting?.failed(explain(error ?? { code: '', message: '' }));
    else waiting?.done(result);
  }

  async signIn(token: string): Promise<string> {
    await this.#socket.send(JSON.stringify({ type: 'auth', access_token: token }));
    return this.#greeted;
  }

  #ask<T>(id: number, message: object): Promise<T> {
    if (!this.open) return Promise.reject(new HostError('connect', GONE));
    const answer = new Promise<T>((done, failed) => {
      this.#waiting.set(id, { done: done as (value: unknown) => void, failed });
    });
    this.#socket.send(JSON.stringify({ id, ...message })).catch((error: unknown) => {
      this.#waiting.get(id)?.failed(error);
      this.#waiting.delete(id);
    });
    return answer;
  }

  call<T>(type: string, more: object = {}): Promise<T> {
    return this.#ask<T>(++this.#next, { type, ...more });
  }

  service(domain: string, service: string, entity: string, data: object = {}): Promise<unknown> {
    return this.call('call_service', { domain, service, service_data: data, target: { entity_id: entity } });
  }

  async subscribe<T>(type: string, more: object, onEvent: (event: T) => void): Promise<() => Promise<void>> {
    const id = ++this.#next;
    this.#listening.set(id, onEvent as (event: unknown) => void);
    await this.#ask(id, { type, ...more }).catch((error: unknown) => {
      this.#listening.delete(id);
      throw error;
    });
    return async () => {
      this.#listening.delete(id);
      await this.call('unsubscribe_events', { subscription: id });
    };
  }

  close(): void {
    this.open = false;
    this.#socket.close();
  }
}

export async function openSession(lab: HomeLab): Promise<Session> {
  const session = new Session(await lab.socket('/api/websocket'));
  try {
    const version = await session.signIn(lab.secret('token'));
    if (!isSince(version))
      throw new HostError('answer', `Version ${version} is too old. Home Assistant 2023.3 or newer is needed`);
    return session;
  } catch (error) {
    session.close();
    throw error;
  }
}

let held: Session | undefined;
let arriving: Promise<unknown> | undefined;

const CHECK = '60s';
const PATIENCE = '20s';

async function keepAlive(lab: HomeLab, session: Session): Promise<void> {
  while (session.open) {
    await lab.sleep(CHECK);
    if (!session.open) return;
    const alive = await Promise.race([
      session.call('ping').then(
        () => true,
        () => false,
      ),
      lab.sleep(PATIENCE).then(() => false),
    ]);
    if (!alive) return session.close();
  }
}

export async function hold(lab: HomeLab, run: (session: Session) => Promise<void>): Promise<void> {
  const opening = openSession(lab);
  arriving = opening.catch(() => undefined);
  const session = await opening.finally(() => {
    arriving = undefined;
  });
  held = session;
  try {
    await run(session);
    await Promise.race([session.ended, keepAlive(lab, session)]);
  } finally {
    if (held === session) held = undefined;
    session.close();
  }
}

export async function use<T>(lab: HomeLab, run: (session: Session) => Promise<T>): Promise<T> {
  await arriving;
  if (held?.open) return run(held);
  const session = await openSession(lab);
  try {
    return await run(session);
  } finally {
    session.close();
  }
}
