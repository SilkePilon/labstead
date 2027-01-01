import { HostError, type Socket } from '@labstead/sdk';
import type { BridgeLab } from './options.ts';
import type { BridgeInfo, Reply, Values, ZigbeeDevice } from './shapes.ts';

interface Waiting {
  done(reply: Reply): void;
  failed(error: unknown): void;
}

const GONE = 'Zigbee2MQTT closed the connection';
const WRONG_TOKEN = 'The token is wrong';
const NOT_HERE = 'There is no Zigbee2MQTT at this address';
const ARRIVAL = '10s';
const ANSWER = 'bridge/response/';
const AVAILABILITY = '/availability';

const isUnauthorized = (error: unknown) => error instanceof Error && /unauthorized|4401/i.test(error.message);

export class Bridge {
  readonly #socket: Socket;
  readonly #waiting = new Map<string, Waiting>();
  readonly #arrived: Promise<void>;
  readonly values = new Map<string, Values>();
  readonly available = new Map<string, boolean>();
  readonly changedAt = new Map<string, number>();
  readonly ended: Promise<void>;
  #arrive!: Waiting;
  #next = 0;
  info: BridgeInfo | undefined;
  devices: ZigbeeDevice[] = [];
  onChange: (topic: string) => void = () => {};
  open = true;

  constructor(socket: Socket) {
    this.#socket = socket;
    this.#arrived = new Promise((done, failed) => {
      this.#arrive = { done: () => done(), failed };
    });
    this.#arrived.catch(() => undefined);
    this.ended = this.#read();
  }

  async #read(): Promise<void> {
    let why: unknown = new HostError('connect', GONE);
    try {
      for await (const part of this.#socket) {
        const text = typeof part === 'string' ? part : new TextDecoder().decode(part);
        const { topic, payload } = JSON.parse(text) as { topic: string; payload: unknown };
        this.#take(topic, payload);
      }
    } catch (error) {
      why = isUnauthorized(error) ? new HostError('login', WRONG_TOKEN) : error;
    } finally {
      this.open = false;
      this.#arrive.failed(why);
      for (const { failed } of this.#waiting.values()) failed(why);
      this.#waiting.clear();
    }
  }

  #take(topic: string, payload: unknown): void {
    if (typeof topic !== 'string') throw new HostError('answer', NOT_HERE);
    if (topic === 'bridge/info') this.info = payload as BridgeInfo;
    else if (topic === 'bridge/devices') this.devices = payload as ZigbeeDevice[];
    else if (topic.startsWith(ANSWER)) {
      const reply = payload as Reply;
      const waiting = this.#waiting.get(reply.transaction ?? '');
      this.#waiting.delete(reply.transaction ?? '');
      waiting?.done(reply);
      return;
    } else if (topic.startsWith('bridge/')) return;
    else if (topic.endsWith(AVAILABILITY)) {
      const state = typeof payload === 'string' ? payload : (payload as { state?: string } | null)?.state;
      this.available.set(topic.slice(0, -AVAILABILITY.length), state === 'online');
    } else if (typeof payload === 'object' && payload !== null) {
      const before = this.values.get(topic);
      const values: Values = { ...before, ...(payload as Values) };
      if (before)
        for (const name of Object.keys(payload))
          if (before[name] !== values[name]) this.changedAt.set(`${topic}/${name}`, Date.now());
      this.values.set(topic, values);
    } else return;
    if (this.isComplete()) this.#arrive.done({ status: 'ok' });
    this.onChange(topic);
  }

  isComplete(): boolean {
    return (
      this.info !== undefined &&
      this.devices.length > 0 &&
      this.devices.every(({ type, friendly_name }) => type === 'Coordinator' || this.values.has(friendly_name))
    );
  }

  async arrive(lab: BridgeLab): Promise<void> {
    await Promise.race([this.#arrived, lab.sleep(ARRIVAL)]);
    if (!this.info) throw new HostError('answer', NOT_HERE);
  }

  async ask(request: string, payload: object): Promise<void> {
    if (!this.open) throw new HostError('connect', GONE);
    const transaction = `labstead-${Date.now()}-${++this.#next}`;
    const answer = new Promise<Reply>((done, failed) => {
      this.#waiting.set(transaction, { done, failed });
    });
    await this.#socket.send(
      JSON.stringify({ topic: `bridge/request/${request}`, payload: { ...payload, transaction } }),
    );
    const { status, error } = await answer;
    if (status === 'error') throw new HostError('service', error ?? 'Zigbee2MQTT refused');
  }

  close(): void {
    this.open = false;
    this.#socket.close();
  }
}

async function openBridge(lab: BridgeLab): Promise<Bridge> {
  const socket = await lab.socket('/api').catch((error: unknown) => {
    throw isUnauthorized(error) ? new HostError('login', WRONG_TOKEN) : error;
  });
  const bridge = new Bridge(socket);
  try {
    await bridge.arrive(lab);
    return bridge;
  } catch (error) {
    bridge.close();
    throw error;
  }
}

let held: Bridge | undefined;
let arriving: Promise<unknown> | undefined;

export async function hold(lab: BridgeLab, run: (bridge: Bridge) => void): Promise<void> {
  const opening = openBridge(lab);
  arriving = opening.catch(() => undefined);
  const bridge = await opening.finally(() => {
    arriving = undefined;
  });
  held = bridge;
  try {
    run(bridge);
    await bridge.ended;
  } finally {
    if (held === bridge) held = undefined;
    bridge.close();
  }
}

export async function use<T>(lab: BridgeLab, run: (bridge: Bridge) => Promise<T> | T): Promise<T> {
  await arriving;
  if (held?.open) return run(held);
  const bridge = await openBridge(lab);
  try {
    return await run(bridge);
  } finally {
    bridge.close();
  }
}
