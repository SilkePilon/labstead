import type { Shell } from '../lab.ts';
import { streamBase } from './box.ts';
import { createLab, type Start } from './lab.ts';
import type { Size } from './pipes.ts';

type Run = (...args: unknown[]) => unknown;

async function feed(shell: Shell, input: AsyncIterable<string | Uint8Array | Size>): Promise<void> {
  try {
    for await (const part of input) {
      if (typeof part === 'string' || part instanceof Uint8Array) await shell.send(part);
      else await shell.resize(part.cols, part.rows);
    }
    await shell.end();
  } catch {
    shell.close();
  }
}

class Output implements AsyncIterableIterator<Uint8Array> {
  #shell: Shell;
  #reading: AsyncIterator<Uint8Array>;

  constructor(shell: Shell) {
    this.#shell = shell;
    this.#reading = shell[Symbol.asyncIterator]();
  }

  [Symbol.asyncIterator](): this {
    return this;
  }

  next(): Promise<IteratorResult<Uint8Array>> {
    return this.#reading.next();
  }

  return(): Promise<IteratorResult<Uint8Array>> {
    this.#shell.close();
    return Promise.resolve({ done: true, value: undefined });
  }
}

Object.setPrototypeOf(Output.prototype, streamBase);

const withLab =
  (run: Run, holder: unknown): Run =>
  (start, ...rest) =>
    run.call(holder, createLab(start as Start), ...rest);

const withShell =
  (run: Run, holder: unknown): Run =>
  async (start, args, input) => {
    const shell = (await run.call(holder, createLab(start as Start), args)) as Shell;
    void feed(shell, input as AsyncIterable<string | Uint8Array | Size>);
    return new Output(shell);
  };

function wrap(value: unknown, path: string, holder: unknown): unknown {
  if (typeof value === 'function') return (path === '.terminal.open' ? withShell : withLab)(value as Run, holder);
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((entry, index) => wrap(entry, `${path}.${index}`, value));
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, wrap(entry, `${path}.${key}`, value)]));
}

export const prepare = (plugin: object): object => wrap(plugin, '', undefined) as object;
