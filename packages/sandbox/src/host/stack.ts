import { SourceMap } from 'node:module';

const FRAME = /^\s*at (?:(.*?) \()?plugin\.js:(\d+):(\d+)\)?$/;

export class StackReader {
  #text: string | undefined;
  #map: SourceMap | undefined;

  constructor(sourceMap: string | undefined) {
    this.#text = sourceMap;
  }

  read(name: string, message: string, stack: string | undefined): string {
    const frames = (stack ?? '').split('\n').flatMap((line) => {
      const found = FRAME.exec(line);
      return found ? [this.#frame(found[1], Number(found[2]), Number(found[3]))] : [];
    });
    return [`${name}: ${message}`, ...frames].join('\n');
  }

  #frame(where: string | undefined, line: number, column: number): string {
    const place = this.#origin(line, column) ?? `plugin.js:${line}:${column}`;
    return where && where !== '<anonymous>' ? `    at ${where} (${place})` : `    at ${place}`;
  }

  #origin(line: number, column: number): string | undefined {
    const entry = this.#open()?.findEntry(line - 1, column - 1);
    if (!entry || !('originalSource' in entry) || !entry.originalSource) return undefined;
    return `${entry.originalSource}:${entry.originalLine + 1}:${entry.originalColumn + 1}`;
  }

  #open(): SourceMap | undefined {
    if (this.#text === undefined) return this.#map;
    try {
      this.#map = new SourceMap(JSON.parse(this.#text));
    } catch {}
    this.#text = undefined;
    return this.#map;
  }
}
