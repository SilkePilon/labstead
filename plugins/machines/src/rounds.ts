export type Sections = Map<string, string[]>;

const parents: Record<string, string> = { zpool: 'mounts', zfs: 'mounts', zstatus: 'mounts', nvidia: 'calm' };
const parentOf = (name: string) => (name.startsWith('btrfs ') ? 'mounts' : parents[name]);

export class Rounds {
  #sections: Sections = new Map();
  #lines: string[] | undefined;
  #rest = '';

  *feed(text: string): Generator<{ sections: Sections; fresh: Set<string> }> {
    const lines = (this.#rest + text).split('\n');
    this.#rest = lines.pop() ?? '';
    for (const line of lines) {
      if (line === '@end') {
        const fresh = this.#fresh;
        this.#fresh = new Set();
        this.#lines = undefined;
        yield { sections: this.#sections, fresh };
      } else if (line.startsWith('@')) this.#open(line.slice(1).trim());
      else this.#lines?.push(line);
    }
  }

  #fresh = new Set<string>();

  #open(name: string): void {
    for (const old of this.#sections.keys()) if (parentOf(old) === name) this.#sections.delete(old);
    this.#lines = [];
    this.#sections.set(name, this.#lines);
    this.#fresh.add(name);
  }
}

export const linesOf = (sections: Sections, name: string): string[] => sections.get(name) ?? [];

export function wordsOf(lines: string[]): Map<string, string> {
  const words = new Map<string, string>();
  for (const line of lines) {
    const [, name, value] = /^([\w.-]+)[ =](.*)$/.exec(line) ?? [];
    if (name !== undefined && value !== undefined && !words.has(name)) words.set(name, unquote(value.trim()));
  }
  return words;
}

export const unquote = (text: string) => /^"(.*)"$/.exec(text)?.[1] ?? /^'(.*)'$/.exec(text)?.[1] ?? text;

export const blocksOf = (lines: string[]): Map<string, string>[] => {
  const blocks: Map<string, string>[] = [new Map()];
  for (const line of lines) {
    if (line === '') blocks.push(new Map());
    const at = line.indexOf('=');
    if (at > 0 && !blocks.at(-1)!.has(line.slice(0, at))) blocks.at(-1)!.set(line.slice(0, at), line.slice(at + 1));
  }
  return blocks.filter((block) => block.size > 0);
};
