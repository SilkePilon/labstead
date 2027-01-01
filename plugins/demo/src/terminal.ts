import type { Shell } from '@labstead/sdk';
import { execute, type Seat } from './shell.ts';
import type { World } from './world.ts';

const CLEAR = '\u001b[2J\u001b[H';
const ERASE = '\b \b';
const ESCAPE = '\u001b';
const KEYS = new RegExp(`${ESCAPE}\\[[A-D]|\\r\\n|[\\s\\S]`, 'g');
const encoder = () => new TextEncoder();

export class DemoTerminal implements Shell {
  #open: () => Promise<World>;
  #seat: Seat;
  #line = '';
  #past: string[] = [];
  #at = 0;
  #chunks: Uint8Array[] = [];
  #waiting: ((step: IteratorResult<Uint8Array>) => void) | undefined;
  #ended = false;
  #busy = Promise.resolve();

  constructor(open: () => Promise<World>, seat: Seat) {
    this.#open = open;
    this.#seat = seat;
    this.#write(`Demo shell on ${seat.machine}. Type help to see what it knows.\r\n${this.#prompt}`);
  }

  get #prompt(): string {
    const { user, machine, folder } = this.#seat;
    return `${user}@${machine}:${folder.replace(/^\/home\/alex/, '~')}${user === 'root' ? '#' : '$'} `;
  }

  async send(data: string | Uint8Array): Promise<void> {
    const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
    this.#busy = this.#busy.then(() => this.#type(text));
    return this.#busy;
  }

  async resize(): Promise<void> {}

  async end(): Promise<void> {
    this.close();
  }

  close(): void {
    this.#ended = true;
    this.#waiting?.({ done: true, value: undefined });
    this.#waiting = undefined;
  }

  [Symbol.asyncIterator](): AsyncIterator<Uint8Array> {
    return {
      next: () => {
        const chunk = this.#chunks.shift();
        if (chunk) return Promise.resolve({ done: false, value: chunk });
        if (this.#ended) return Promise.resolve({ done: true, value: undefined });
        return new Promise((resolve) => {
          this.#waiting = resolve;
        });
      },
      return: () => {
        this.close();
        return Promise.resolve({ done: true, value: undefined });
      },
    };
  }

  #write(text: string): void {
    if (this.#ended) return;
    const value = encoder().encode(text);
    const waiting = this.#waiting;
    this.#waiting = undefined;
    if (waiting) waiting({ done: false, value });
    else this.#chunks.push(value);
  }

  #replace(line: string): void {
    this.#write(ERASE.repeat(this.#line.length) + line);
    this.#line = line;
  }

  async #type(text: string): Promise<void> {
    for (const [key] of text.matchAll(KEYS)) {
      if (this.#ended) return;
      if (key === '\r' || key === '\n' || key === '\r\n') await this.#enter();
      else if (key === '\u007f' || key === '\b') this.#erase();
      else if (key === '\u0003') this.#cancel();
      else if (key === '\u0004' && this.#line === '') this.#leave();
      else if (key === '\u001b[A') this.#recall(-1);
      else if (key === '\u001b[B') this.#recall(1);
      else if (key >= ' ' && !key.startsWith('\u001b')) {
        this.#line += key;
        this.#write(key);
      }
    }
  }

  #erase(): void {
    if (this.#line === '') return;
    this.#line = this.#line.slice(0, -1);
    this.#write(ERASE);
  }
  #cancel(): void {
    this.#line = '';
    this.#write(`^C\r\n${this.#prompt}`);
  }
  #leave(): void {
    this.#write('logout\r\n');
    this.close();
  }
  #recall(way: number): void {
    this.#at = Math.max(0, Math.min(this.#past.length, this.#at + way));
    this.#replace(this.#past[this.#at] ?? '');
  }

  async #enter(): Promise<void> {
    const line = this.#line.trim();
    this.#line = '';
    this.#write('\r\n');
    if (line !== '') this.#past.push(line);
    this.#at = this.#past.length;
    const { out, err, folder, clear, leave } = execute(await this.#open(), this.#seat, line);
    if (leave) {
      this.#leave();
      return;
    }
    if (folder !== undefined) this.#seat = { ...this.#seat, folder };
    const text = [out, err].filter(Boolean).join('\n').replaceAll('\n', '\r\n');
    this.#write(`${clear ? CLEAR : ''}${text === '' ? '' : `${text}\r\n`}${this.#prompt}`);
  }
}
