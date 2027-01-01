export type Token =
  | { type: 'path'; root: string; keys: string[] }
  | { type: 'value'; value: string | number | boolean | null; quoted: boolean }
  | { type: 'sign'; sign: string };

export class ExpressionError extends Error {
  override name = 'ExpressionError';
}

const signs = ['==', '!=', '<=', '>=', '<', '>', '|', '='];
const isSpace = (letter: string | undefined) => letter === ' ' || letter === '\t' || letter === '\n';
const isKeyPart = (letter: string | undefined) => letter !== undefined && /[A-Za-z0-9_-]/.test(letter);
const constants: Record<string, boolean | null> = { true: true, false: false, null: null };

class Reader {
  readonly text: string;
  at = 0;

  constructor(text: string) {
    this.text = text;
  }

  fail(problem: string): never {
    throw new ExpressionError(`${problem} at character ${this.at + 1} of "${this.text}"`);
  }

  word(): string {
    const from = this.at;
    while (isKeyPart(this.text[this.at])) this.at++;
    return this.text.slice(from, this.at);
  }

  quoted(): string {
    const quote = this.text[this.at]!;
    const end = this.text.indexOf(quote, this.at + 1);
    if (end < 0) this.fail('A quote is not closed');
    const inside = this.text.slice(this.at + 1, end);
    this.at = end + 1;
    return inside;
  }

  bracket(): string {
    this.at++;
    const next = this.text[this.at];
    const key = next === '"' || next === "'" ? this.quoted() : this.word();
    if (key === '' || this.text[this.at] !== ']') this.fail('A [ is not closed');
    this.at++;
    return key;
  }

  path(): Token {
    let root = '';
    if (this.text[this.at] === '$') {
      this.at++;
      root = this.word();
      if (root === '') this.fail('A name is missing after $');
    }
    const keys: string[] = [];
    for (;;) {
      const letter = this.text[this.at];
      if (letter === '[') keys.push(this.bracket());
      else if (letter === '.') {
        this.at++;
        if (this.text[this.at] === '[') continue;
        const key = this.word();
        if (key !== '') keys.push(key);
        else if (keys.length > 0 || root !== '') this.fail('A name is missing after .');
        else return { type: 'path', root, keys };
      } else return { type: 'path', root, keys };
    }
  }

  plain(): Token {
    const from = this.at;
    while (this.at < this.text.length && !isSpace(this.text[this.at]) && !'|=<>!\'"'.includes(this.text[this.at]!))
      this.at++;
    const word = this.text.slice(from, this.at);
    if (word === '') this.fail('This is not understood');
    if (Object.hasOwn(constants, word)) return { type: 'value', value: constants[word]!, quoted: false };
    return { type: 'value', value: /^-?\d+(\.\d+)?$/.test(word) ? Number(word) : word, quoted: false };
  }

  next(): Token | undefined {
    while (isSpace(this.text[this.at])) this.at++;
    const letter = this.text[this.at];
    if (letter === undefined) return undefined;
    const sign = signs.find((candidate) => this.text.startsWith(candidate, this.at));
    if (sign) {
      this.at += sign.length;
      return { type: 'sign', sign };
    }
    if (letter === '.' || letter === '$') return this.path();
    if (letter === '"' || letter === "'") return { type: 'value', value: this.quoted(), quoted: true };
    return this.plain();
  }
}

export function readTokens(text: string): Token[] {
  const reader = new Reader(text);
  const tokens: Token[] = [];
  for (let token = reader.next(); token; token = reader.next()) tokens.push(token);
  return tokens;
}
