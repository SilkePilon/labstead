import { asNumber, filters } from './filters.ts';
import { ExpressionError, readTokens, type Token } from './words.ts';

export type Scope = Record<string, unknown>;
type Run = (scope: Scope) => unknown;

const MOST = 500;
const compiled = new Map<string, Run>();
const roots = new Set(['', 'answer', 'key', 'index', 'config', 'settings', 'item', 'input']);

const step = (holder: unknown, key: string): unknown => {
  if (holder === null || typeof holder !== 'object') return undefined;
  if (Array.isArray(holder)) return /^-?\d+$/.test(key) ? holder.at(Number(key)) : undefined;
  return Object.hasOwn(holder, key) ? (holder as Scope)[key] : undefined;
};

const compare: Record<string, (left: unknown, right: unknown) => boolean> = {
  '==': (left, right) => left === right || (left !== undefined && left !== null && String(left) === String(right)),
  '!=': (left, right) => !compare['==']!(left, right),
  '<': (left, right) => (asNumber(left) ?? Number.NaN) < (asNumber(right) ?? Number.NaN),
  '>': (left, right) => (asNumber(left) ?? Number.NaN) > (asNumber(right) ?? Number.NaN),
  '<=': (left, right) => (asNumber(left) ?? Number.NaN) <= (asNumber(right) ?? Number.NaN),
  '>=': (left, right) => (asNumber(left) ?? Number.NaN) >= (asNumber(right) ?? Number.NaN),
};

class Parser {
  readonly #text: string;
  readonly #tokens: Token[];
  #at = 0;

  constructor(text: string) {
    this.#text = text;
    this.#tokens = readTokens(text);
  }

  parse(): Run {
    let run = this.#either();
    while (this.#sign('|')) run = this.#filter(run);
    if (this.#at < this.#tokens.length) this.#fail('There is something left');
    return run;
  }

  #fail(problem: string): never {
    throw new ExpressionError(`${problem} in "${this.#text}"`);
  }

  #sign(sign: string): boolean {
    const token = this.#tokens[this.#at];
    if (token?.type !== 'sign' || token.sign !== sign) return false;
    this.#at++;
    return true;
  }

  #isWord(word: string): boolean {
    const token = this.#tokens[this.#at];
    return token?.type === 'value' && !token.quoted && token.value === word;
  }

  #either(): Run {
    const options = [this.#compared()];
    while (this.#isWord('or')) {
      this.#at++;
      options.push(this.#compared());
    }
    if (options.length === 1) return options[0]!;
    return (scope) => {
      for (const option of options) {
        const value = option(scope);
        if (value !== undefined && value !== null && value !== false && value !== '') return value;
      }
      return options.at(-1)!(scope);
    };
  }

  #compared(): Run {
    const left = this.#value();
    const token = this.#tokens[this.#at];
    const test = token?.type === 'sign' ? compare[token.sign] : undefined;
    if (!test) return left;
    this.#at++;
    const right = this.#value();
    return (scope) => test(left(scope), right(scope));
  }

  #value(): Run {
    const token = this.#tokens[this.#at++];
    if (!token || token.type === 'sign') return this.#fail('A value is missing');
    if (token.type === 'value') return () => token.value;
    if (!roots.has(token.root))
      return this.#fail(
        `$${token.root} does not exist. There are ${[...roots]
          .filter(Boolean)
          .map((root) => `$${root}`)
          .join(', ')}`,
      );
    return (scope) => token.keys.reduce(step, scope[token.root]);
  }

  #filter(run: Run): Run {
    const token = this.#tokens[this.#at++];
    const name = token?.type === 'value' ? String(token.value) : '';
    const filter = Object.hasOwn(filters, name) ? filters[name] : undefined;
    if (!filter) return this.#fail(`There is no "${name}". There are ${Object.keys(filters).join(', ')}`);
    const args: Run[] = [];
    const pairs: [string, Run][] = [];
    for (let next = this.#tokens[this.#at]; next && next.type !== 'sign'; next = this.#tokens[this.#at]) {
      const value = this.#value();
      if (this.#sign('=')) {
        if (next.type !== 'value') return this.#fail('Only a word can stand before =');
        pairs.push([String(next.value), this.#value()]);
      } else args.push(value);
    }
    return (scope) =>
      filter(run(scope), {
        args: args.map((arg) => arg(scope)),
        pairs: new Map(pairs.map(([key, value]) => [key, value(scope)])),
      });
  }
}

const isExpression = (text: string) => /^(\.|\$[a-z])/.test(text);

function template(text: string): Run {
  const parts: (string | Run)[] = [];
  let from = 0;
  for (let at = text.indexOf('{'); at >= 0; at = text.indexOf('{', from)) {
    const end = text.indexOf('}', at);
    if (end < 0) throw new ExpressionError(`A { is not closed in "${text}"`);
    const inside = text.slice(at + 1, end).trim();
    if (!isExpression(inside)) throw new ExpressionError(`"{${inside}}" has to start with . or $ in "${text}"`);
    parts.push(text.slice(from, at), new Parser(inside).parse());
    from = end + 1;
  }
  parts.push(text.slice(from));
  return (scope) => parts.map((part) => (typeof part === 'string' ? part : (part(scope) ?? ''))).join('');
}

export function compile(text: string): Run {
  const known = compiled.get(text);
  if (known) return known;
  if (text.length > MOST) throw new ExpressionError(`"${text.slice(0, 40)}…" is longer than ${MOST} characters`);
  const trimmed = text.trim();
  const run = isExpression(trimmed) ? new Parser(trimmed).parse() : trimmed.includes('{') ? template(text) : () => text;
  compiled.set(text, run);
  return run;
}

export function fill(value: unknown, scope: Scope): unknown {
  if (typeof value === 'string') return compile(value)(scope);
  if (Array.isArray(value)) return value.map((entry) => fill(entry, scope));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, fill(entry, scope)]));
}

export function fillPath(path: string, scope: Scope): string {
  return path.replace(/\{([^}]*)\}/g, (_all, inside: string) =>
    encodeURIComponent(String(compile(inside.trim())(scope) ?? '')),
  );
}

export function checkExpressions(value: unknown, found: (problem: string) => void): void {
  if (Array.isArray(value)) for (const entry of value) checkExpressions(entry, found);
  else if (value !== null && typeof value === 'object')
    for (const entry of Object.values(value)) checkExpressions(entry, found);
  else if (typeof value === 'string') {
    try {
      compile(value);
    } catch (error) {
      found(error instanceof Error ? error.message : String(error));
    }
  }
}
