import { setTimeout as wait } from 'node:timers/promises';
import { HostError } from '@labstead/sdk/runtime';
import { stopReason } from './faults.ts';

const MB = 2 ** 20;
export const LARGEST_ANSWER = 50 * MB;
const BYTES_PER_MINUTE = 200 * MB;
const WAITING = 256;

export class Gate {
  #free: number;
  #waiting: (() => void)[] = [];

  constructor(places: number) {
    this.#free = places;
  }

  async enter(signal: AbortSignal): Promise<() => void> {
    signal.throwIfAborted();
    if (this.#free > 0) this.#free--;
    else await this.#queue(signal);
    let left = false;
    return () => {
      if (left) return;
      left = true;
      const next = this.#waiting.shift();
      if (next) next();
      else this.#free++;
    };
  }

  #queue(signal: AbortSignal): Promise<void> {
    if (this.#waiting.length >= WAITING) throw new HostError('limit', `More than ${WAITING} requests are waiting`);
    return new Promise((resolve, reject) => {
      const go = () => {
        signal.removeEventListener('abort', stop);
        resolve();
      };
      const stop = () => {
        this.#waiting.splice(this.#waiting.indexOf(go), 1);
        reject(stopReason(signal));
      };
      this.#waiting.push(go);
      signal.addEventListener('abort', stop, { once: true });
    });
  }
}

class Meter {
  #left = BYTES_PER_MINUTE;
  #at = performance.now();

  spend(bytes: number, signal: AbortSignal): Promise<void> | undefined {
    const now = performance.now();
    this.#left = Math.min(BYTES_PER_MINUTE, this.#left + ((now - this.#at) / 60_000) * BYTES_PER_MINUTE) - bytes;
    this.#at = now;
    if (this.#left >= 0) return undefined;
    return wait((-this.#left / BYTES_PER_MINUTE) * 60_000, undefined, { signal });
  }
}

const most = { stream: 128, socket: 48 } as const;

export class Allowance {
  readonly requests = new Gate(16);
  readonly #meter = new Meter();
  readonly #closing = new AbortController();
  readonly #open = { stream: 0, socket: 0 };

  get signal(): AbortSignal {
    return this.#closing.signal;
  }

  hold(what: keyof typeof most): () => void {
    if (this.#open[what] >= most[what]) throw new HostError('limit', `More than ${most[what]} ${what}s are open`);
    this.#open[what]++;
    let held = true;
    return () => {
      if (held) this.#open[what]--;
      held = false;
    };
  }

  spend(bytes: number): Promise<void> | undefined {
    return this.#meter.spend(bytes, this.signal);
  }

  close(): void {
    this.#closing.abort(new HostError('stopped', 'The plugin was stopped'));
  }
}
