import { HostError, type Socket } from '@labstead/sdk';
import { type FlowLab, tokenNow } from './options.ts';

export interface Status {
  text?: string;
  fill?: string;
  at?: number;
}
interface RuntimeState {
  error?: string;
  types?: string[];
  modules?: { module?: string }[];
}
interface Message {
  topic?: string;
  data?: unknown;
  auth?: 'ok' | 'fail';
}

const trouble =
  /disconnect|not.connected|no connection|error|fail|refused|unavailable|unreachable|offline|time.?out|invalid|missing/i;
const retrying = /connecting/i;
const STUCK = 30_000;
export const isTrouble = ({ fill, text = '', at = Date.now() }: Status) =>
  (fill === 'red' && trouble.test(text)) || (retrying.test(text) && Date.now() - at > STUCK);

const ARRIVAL = '1500ms';
const STATUS = 'status/';
const STATE = 'notification/runtime-state';
const DEPLOY = 'notification/runtime-deploy';

export class Comms {
  readonly #socket: Socket;
  readonly statuses = new Map<string, Status>();
  readonly ended: Promise<void>;
  state: RuntimeState = {};
  onStatus: () => void = () => {};
  onDeploy: () => void = () => {};
  open = true;
  #revision: string | undefined;
  #accept: () => void = () => {};

  constructor(socket: Socket) {
    this.#socket = socket;
    this.ended = this.#read();
    this.ended.catch(() => undefined);
  }

  async #read(): Promise<void> {
    try {
      for await (const part of this.#socket) {
        const text = typeof part === 'string' ? part : new TextDecoder().decode(part);
        const found = JSON.parse(text) as Message | Message[];
        for (const message of Array.isArray(found) ? found : [found]) this.#take(message);
      }
    } finally {
      this.open = false;
    }
  }

  #take({ topic = '', data, auth }: Message): void {
    if (auth === 'fail') throw new HostError('denied', 'This user may not read the state of nodes');
    if (auth === 'ok') this.#accept();
    if (topic.startsWith(STATUS)) {
      this.#note(topic.slice(STATUS.length), (data ?? {}) as Status);
    } else if (topic === STATE) {
      this.state = (data ?? {}) as RuntimeState;
      this.onStatus();
    } else if (topic === DEPLOY) {
      const { revision } = (data ?? {}) as { revision?: string };
      if (this.#revision !== undefined && revision !== this.#revision) this.onDeploy();
      this.#revision = revision;
    }
  }

  #note(id: string, status: Status): void {
    const before = this.statuses.get(id);
    if (before && isTrouble(before) && retrying.test(status.text ?? '')) return;
    this.statuses.set(id, { ...status, at: before?.text === status.text ? before?.at : Date.now() });
    this.onStatus();
  }

  async start(): Promise<void> {
    const token = tokenNow();
    if (token) {
      const accepted = new Promise<void>((done) => {
        this.#accept = done;
      });
      this.#socket.send(JSON.stringify({ auth: token })).catch(() => undefined);
      await Promise.race([accepted, this.ended]);
    }
    for (const topic of ['status/#', 'notification/#']) await this.#socket.send(JSON.stringify({ subscribe: topic }));
  }

  close(): void {
    this.open = false;
    this.#socket.close();
  }
}

let held: Comms | undefined;

export async function openComms(lab: FlowLab): Promise<Comms> {
  const comms = new Comms(await lab.socket('/comms'));
  await comms.start();
  return comms;
}

export async function hold(lab: FlowLab, run: (comms: Comms) => void): Promise<void> {
  const comms = await openComms(lab);
  held = comms;
  try {
    run(comms);
    await comms.ended;
  } finally {
    if (held === comms) held = undefined;
    comms.close();
  }
}

export async function listen(lab: FlowLab): Promise<Pick<Comms, 'statuses' | 'state'>> {
  if (held?.open) return held;
  const comms = await openComms(lab);
  try {
    await Promise.race([comms.ended, lab.sleep(ARRIVAL)]);
    return comms;
  } finally {
    comms.close();
  }
}
