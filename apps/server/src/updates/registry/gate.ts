import { type Clock, DAY, HOUR, MINUTE, realClock, SECOND } from '../clock.ts';

export class Busy extends Error {
  readonly host: string;
  readonly until: number;
  constructor(host: string, until: number) {
    super(`${host} accepts no requests until ${new Date(until).toISOString()}`);
    this.host = host;
    this.until = until;
  }
}
export class Refused extends Error {
  readonly status: number;
  readonly url: string;
  constructor(status: number, url: string) {
    super(`HTTP ${status} from ${new URL(url).host}`);
    this.status = status;
    this.url = url;
  }
}

export interface Asked {
  method?: 'GET' | 'HEAD';
  headers?: Record<string, string>;
  ok?: number[];
  most?: number;
}
export interface Reply {
  status: number;
  url: string;
  headers: Headers;
  text(): string;
  json<T>(): T;
}
export interface Gate {
  ask(url: string, options?: Asked): Promise<Reply>;
  pausedUntil(host: string): number;
  left(host: string): number | undefined;
  counts(): Record<string, number>;
}
export interface Pace {
  every: number;
  burst: number;
  daily: number;
}
export interface GateState {
  paused: Record<string, number>;
  faults: Record<string, number>;
  day: number;
  used: Record<string, number>;
}
export interface GateOptions {
  clock?: Clock;
  fetch?: typeof fetch;
  pace?: (family: string) => Pace;
  timeout?: number;
  keep?: { load(): GateState | undefined; save(state: GateState): void };
}

export const DOCKER = 'docker.io';
export const familyOf = (host: string) => (/(^|\.)docker\.(io|com)$/.test(host) ? DOCKER : host);
export const paceOf = (family: string): Pace =>
  family === DOCKER ? { every: 6 * SECOND, burst: 5, daily: 600 } : { every: SECOND, burst: 6, daily: 3000 };

const number = (value: string | null) => {
  const found = Number.parseInt(value ?? '', 10);
  return Number.isFinite(found) ? found : undefined;
};

const pullsLeft = (headers: Headers) => {
  const text = headers.get('ratelimit-remaining') ?? headers.get('x-ratelimit-remaining');
  const window = number(/w=(\d+)/.exec(text ?? '')?.[1] ?? null);
  return window !== undefined && window < 600 ? undefined : number(text);
};

const waitOf = (headers: Headers, now: number) => {
  const after = headers.get('retry-after');
  const seconds = number(after);
  if (after && seconds !== undefined && /^\d+$/.test(after.trim())) return seconds * 1000;
  if (after && Number.isFinite(Date.parse(after))) return Math.max(0, Date.parse(after) - now);
  const reset = number(headers.get('x-ratelimit-reset'));
  return reset && reset * 1000 > now ? reset * 1000 - now : undefined;
};

const read = async (response: Response, host: string, most: number) => {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > most) throw new Error(`Answer of ${host} is larger than ${most} bytes`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
};

export const createGate = ({
  clock = realClock,
  fetch: send = fetch,
  pace = paceOf,
  timeout = 30_000,
  keep,
}: GateOptions = {}): Gate => {
  const dayOf = () => Math.floor(clock.now() / DAY);
  const state = keep?.load() ?? { paused: {}, faults: {}, day: dayOf(), used: {} };
  const left = new Map<string, number>();
  const counts = new Map<string, number>();
  const ready = new Map<string, number>();

  const pause = (family: string, wait: number) => {
    const until = clock.now() + wait;
    state.paused[family] = until;
    keep?.save(state);
    return until;
  };
  const limited = (family: string, headers: Headers, blocked: boolean) => {
    const times = (state.faults[family] ?? 0) + 1;
    state.faults[family] = times;
    const growing = (blocked ? 2 * HOUR : MINUTE) * 2 ** Math.min(times - 1, 6);
    return pause(family, Math.min(DAY, Math.max(waitOf(headers, clock.now()) ?? 0, growing)));
  };
  const turn = async (family: string) => {
    const { every, burst } = pace(family);
    const at = Math.max(ready.get(family) ?? 0, clock.now() - every * burst) + every;
    ready.set(family, at);
    if (at > clock.now()) await clock.wait(at - clock.now());
  };
  const spend = (family: string) => {
    if (state.day !== dayOf()) {
      state.day = dayOf();
      state.used = {};
    }
    const used = (state.used[family] ?? 0) + 1;
    if (used > pace(family).daily) throw new Busy(family, pause(family, (state.day + 1) * DAY - clock.now()));
    state.used[family] = used;
    if (used % 10 === 0) keep?.save(state);
  };
  const stopWhenPaused = (family: string) => {
    const until = state.paused[family] ?? 0;
    if (until > clock.now()) throw new Busy(family, until);
  };

  return {
    pausedUntil: (host) => state.paused[familyOf(host)] ?? 0,
    left: (host) => left.get(host),
    counts: () => Object.fromEntries(counts),
    async ask(url, { method = 'GET', headers = {}, ok = [], most = 16 * 1024 * 1024 } = {}) {
      const { host, hostname } = new URL(url);
      const family = familyOf(hostname);
      stopWhenPaused(family);
      await turn(family);
      stopWhenPaused(family);
      spend(family);
      counts.set(host, (counts.get(host) ?? 0) + 1);
      const response = await send(url, {
        method,
        headers: { 'user-agent': 'labstead', ...headers },
        signal: AbortSignal.timeout(timeout),
      });
      const { status } = response;
      const remaining = pullsLeft(response.headers);
      if (remaining !== undefined) left.set(host, remaining);
      const blocked = status === 403 && family === DOCKER;
      const busy = status === 429 || (status === 403 && remaining === 0);
      if (blocked || busy || (status === 503 && response.headers.has('retry-after'))) {
        await response.body?.cancel();
        throw new Busy(family, limited(family, response.headers, blocked));
      }
      delete state.faults[family];
      if (!response.ok && !ok.includes(status)) {
        await response.body?.cancel();
        throw new Refused(status, url);
      }
      const body = method === 'HEAD' ? '' : await read(response, host, most);
      return {
        status,
        url: response.url || url,
        headers: response.headers,
        text: () => body,
        json: <T>() => JSON.parse(body) as T,
      };
    },
  };
};
