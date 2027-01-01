import type { ServerEvent } from '@labstead/sdk';

export class EventReader {
  #decoder = new TextDecoder();
  #rest = '';
  #event = '';
  #data: string[] = [];
  #id: string | undefined;

  read(chunk: Uint8Array): ServerEvent[] {
    const text = this.#rest + this.#decoder.decode(chunk, { stream: true });
    const open = text.endsWith('\r') ? 1 : 0;
    const lines = text.slice(0, text.length - open).split(/\r\n|\n|\r/);
    this.#rest = lines.pop()! + text.slice(text.length - open);
    return lines.flatMap((line) => this.#take(line));
  }

  #take(line: string): ServerEvent[] {
    if (line === '') return this.#finish();
    const mark = line.indexOf(':');
    if (mark === 0) return [];
    const field = mark < 0 ? line : line.slice(0, mark);
    const value = mark < 0 ? '' : line.slice(mark + 1).replace(/^ /, '');
    if (field === 'event') this.#event = value;
    else if (field === 'data') this.#data.push(value);
    else if (field === 'id' && !value.includes('\0')) this.#id = value;
    return [];
  }

  #finish(): ServerEvent[] {
    const data = this.#data;
    const event = this.#event || 'message';
    this.#data = [];
    this.#event = '';
    if (data.length === 0) return [];
    return [{ event, data: data.join('\n'), ...(this.#id === undefined ? {} : { id: this.#id }) }];
  }
}
