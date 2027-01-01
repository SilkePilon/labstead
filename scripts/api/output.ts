const closing = (text: string, from: number) => {
  let depth = 0;
  for (let at = from; at < text.length; at++) {
    if (text[at] === '<') depth++;
    if (text[at] === '>' && --depth === 0) return at;
  }
  throw new Error('A type in the protocol has no end');
};
const tidy = (type: string) => type.replace(/\s+/g, ' ').replace(/; }/g, ' }').replace(/^\| /, '').trim();

export function* outputsIn(source: string): Generator<[name: string, type: string]> {
  for (const found of source.matchAll(/'([a-z]+\.\w+)': (?:call|read)</g)) {
    const from = found.index + found[0].length - 1;
    yield [found[1]!, tidy(source.slice(from + 1, closing(source, from)))];
  }
}
