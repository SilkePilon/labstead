const MAX_PENDING = 256;
const MAX_TIMERS = 1000;
const MAX_POSTS = 5000;
const MESSAGES_IN_FLIGHT = 8;

export class Quota {
  #messageBytes: number;
  #hosts = new Map<number, number>();
  #bytes = 0;
  #posts = 0;

  constructor(messageBytes: number) {
    this.#messageBytes = messageBytes;
  }

  beginRun(): void {
    this.#posts = 0;
  }

  post(size: number): string {
    if (size > this.#messageBytes) return `The message is larger than ${this.#messageBytes / 2 ** 20} MB`;
    return ++this.#posts > MAX_POSTS ? 'Too many messages at once' : '';
  }

  ask(id: number, size: number): string {
    if (this.#hosts.has(id)) return 'The host call already runs';
    if (this.#hosts.size >= MAX_PENDING) return `More than ${MAX_PENDING} host calls at the same time`;
    if (this.#bytes + size > this.#messageBytes * MESSAGES_IN_FLIGHT) return 'Too much data on its way to the host';
    this.#hosts.set(id, size);
    this.#bytes += size;
    return '';
  }

  settle(id: number): void {
    this.#bytes -= this.#hosts.get(id) ?? 0;
    this.#hosts.delete(id);
  }

  timer(running: number): string {
    return running >= MAX_TIMERS ? `More than ${MAX_TIMERS} timers at the same time` : '';
  }
}
