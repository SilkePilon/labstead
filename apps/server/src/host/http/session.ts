import { milliseconds } from '@labstead/sdk/runtime';
import type { SessionAnswer } from '../types.ts';
import type { CookieJar } from './cookies.ts';

interface Opened {
  number: number;
  answer: SessionAnswer;
  until: number;
}

const QUIET_MS = 60_000;

export class SessionKeeper {
  #cookies: CookieJar;
  #opened: Opened | undefined;
  #opening: Promise<Opened> | undefined;
  #last = 0;
  #dropped = 0;
  #quietUntil = 0;

  constructor(cookies: CookieJar) {
    this.#cookies = cookies;
  }

  async get(open: (signal: AbortSignal) => Promise<SessionAnswer>, signal: AbortSignal): Promise<Opened> {
    if (this.#opened && this.#opened.until > Date.now()) return this.#opened;
    this.#opening ??= this.#open(open, signal).finally(() => {
      this.#opening = undefined;
    });
    return this.#opening;
  }

  refused(session: Opened): boolean {
    if (session.number <= this.#dropped) return true;
    if (Date.now() < this.#quietUntil) return false;
    this.#dropped = session.number;
    this.#opened = undefined;
    this.#quietUntil = Date.now() + QUIET_MS;
    return true;
  }

  async #open(open: (signal: AbortSignal) => Promise<SessionAnswer>, signal: AbortSignal): Promise<Opened> {
    this.#cookies.clear();
    const answer = (await open(signal)) ?? {};
    const until = answer.ttl ? Date.now() + milliseconds(answer.ttl) : Number.POSITIVE_INFINITY;
    this.#opened = { number: ++this.#last, answer, until };
    return this.#opened;
  }
}
