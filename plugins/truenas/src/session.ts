import { HostError, type Socket } from '@labstead/sdk';
import type { NasLab } from './options.ts';

const METHOD_FAILED = -32001;
const METHOD_MISSING = -32601;
const UNREACHED = 'This version has no websocket API. TrueNAS 25.04 or newer is needed';

interface Failure {
  code: number;
  message?: string;
  data?: { errname?: string; reason?: string; extra?: unknown };
}
interface Message {
  id?: number | null;
  result?: unknown;
  error?: Failure;
  method?: string;
  params?: { collection: string; msg?: string; id?: unknown; fields?: unknown };
}
export interface Change {
  collection: string;
  fields: unknown;
}
interface Waiting {
  method: string;
  done(value: unknown): void;
  failed(error: unknown): void;
}

export class NasError extends HostError {
  readonly word: string | undefined;

  constructor(code: 'denied' | 'missing' | 'service' | 'input' | 'limit', text: string, name?: string) {
    super(code, text);
    this.word = name;
  }
}

function explain(method: string, { code, message, data }: Failure): NasError {
  const name = data?.errname;
  const text = (data?.reason ?? message ?? 'TrueNAS refused').replace(/^\[\w+\] /, '').trim();
  if (name === 'EACCES' || /not authorized/i.test(text))
    return new NasError('denied', `The API key may not use ${method}`, name);
  if (/rate limit/i.test(text))
    return new NasError('limit', 'TrueNAS allows only a few sign-ins per minute. It works again in a minute', name);
  if (code === METHOD_MISSING) return new NasError('missing', `This version does not have ${method}`, name);
  return new NasError(code === METHOD_FAILED ? 'service' : 'input', text, name);
}

export class Session {
  readonly #socket: Socket;
  readonly #waiting = new Map<number, Waiting>();
  readonly #onChange: (change: Change) => void;
  readonly ended: Promise<void>;
  #next = 0;
  open = true;

  constructor(socket: Socket, onChange: (change: Change) => void = () => {}) {
    this.#socket = socket;
    this.#onChange = onChange;
    this.ended = this.#read();
  }

  async #read(): Promise<void> {
    let why: unknown = new HostError('connect', 'TrueNAS closed the connection');
    try {
      for await (const part of this.#socket) this.#take(JSON.parse(String(part)) as Message);
    } catch (error) {
      why = error;
    } finally {
      this.open = false;
      for (const { failed } of this.#waiting.values()) failed(why);
      this.#waiting.clear();
    }
  }

  #take({ id, result, error, method, params }: Message): void {
    if (method === 'collection_update' && params)
      this.#onChange({ collection: params.collection, fields: params.fields });
    if (typeof id !== 'number') return;
    const waiting = this.#waiting.get(id);
    this.#waiting.delete(id);
    if (error) waiting?.failed(explain(waiting.method, error));
    else waiting?.done(result);
  }

  call<T>(method: string, ...params: unknown[]): Promise<T> {
    if (!this.open) return Promise.reject(new HostError('connect', 'TrueNAS closed the connection'));
    const id = ++this.#next;
    const answer = new Promise<T>((done, failed) => {
      this.#waiting.set(id, { method, done: done as (value: unknown) => void, failed });
    });
    this.#socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params })).catch((error: unknown) => {
      this.#waiting.get(id)?.failed(error);
      this.#waiting.delete(id);
    });
    return answer;
  }

  close(): void {
    this.open = false;
    this.#socket.close();
  }
}

export async function openSession(lab: NasLab, onChange?: (change: Change) => void): Promise<Session> {
  if (!/^https:/i.test(lab.config.address.trim()))
    throw new HostError(
      'input',
      'Use the address with https://. TrueNAS ends every API key that is sent without encryption',
    );
  const socket = await lab.socket('/api/current').catch((error: unknown) => {
    throw error instanceof HostError && error.code === 'missing' ? new HostError('answer', UNREACHED) : error;
  });
  const session = new Session(socket, onChange);
  try {
    const { response_type: answer } = await session.call<{ response_type: string }>('auth.login_ex', {
      mechanism: 'API_KEY_PLAIN',
      username: lab.config.user,
      api_key: lab.secret('key'),
    });
    if (answer === 'SUCCESS') return session;
    throw new HostError('login', answer === 'EXPIRED' ? 'The API key has expired' : 'The API key or the user is wrong');
  } catch (error) {
    session.close();
    throw error;
  }
}

let held: Session | undefined;
let arriving: Promise<unknown> | undefined;

export async function hold(lab: NasLab, onChange: (change: Change) => void, run: (session: Session) => Promise<void>) {
  const opening = openSession(lab, onChange);
  arriving = opening.catch(() => undefined);
  const session = await opening.finally(() => {
    arriving = undefined;
  });
  held = session;
  try {
    await run(session);
    await session.ended;
  } finally {
    if (held === session) held = undefined;
    session.close();
  }
}

export async function use<T>(lab: NasLab, run: (session: Session) => Promise<T>): Promise<T> {
  await arriving;
  if (held?.open) return run(held);
  const session = await openSession(lab);
  try {
    return await run(session);
  } finally {
    session.close();
  }
}
