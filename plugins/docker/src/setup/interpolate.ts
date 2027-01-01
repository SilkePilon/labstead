export type Values = Record<string, string | undefined>;

const nameAt = /^[A-Za-z_][A-Za-z0-9_]*/;

function closing(text: string, from: number): number {
  let depth = 1;
  for (let at = from; at < text.length; at++) {
    if (text[at] === '$' && text[at + 1] === '{') depth++;
    else if (text[at] === '}' && --depth === 0) return at;
  }
  return -1;
}

export interface Filled {
  text: string;
  missing: string[];
}

export function interpolate(text: string, values: Values): Filled {
  const missing: string[] = [];
  const fill = (part: string): string => {
    let out = '';
    let at = 0;
    while (at < part.length) {
      const next = part.indexOf('$', at);
      if (next < 0) return out + part.slice(at);
      out += part.slice(at, next);
      const after = part.slice(next + 1);
      if (after.startsWith('$')) {
        out += '$';
        at = next + 2;
        continue;
      }
      const plain = nameAt.exec(after)?.[0];
      if (plain) {
        if (values[plain] === undefined) missing.push(plain);
        out += values[plain] ?? '';
        at = next + 1 + plain.length;
        continue;
      }
      const end = after.startsWith('{') ? closing(part, next + 2) : -1;
      if (end < 0) {
        out += '$';
        at = next + 1;
        continue;
      }
      out += expand(part.slice(next + 2, end));
      at = end + 1;
    }
    return out;
  };
  const expand = (inside: string): string => {
    const name = nameAt.exec(inside)?.[0] ?? '';
    const [, mark = '', rest = ''] = /^(:?[-?+])?(.*)$/s.exec(inside.slice(name.length)) ?? [];
    const value = values[name];
    const has = mark.startsWith(':') ? Boolean(value) : value !== undefined;
    if (mark.endsWith('-')) return has ? value! : fill(rest);
    if (mark.endsWith('+')) return has ? fill(rest) : '';
    if (!has) missing.push(name);
    return value ?? '';
  };
  return { text: fill(text), missing };
}

export function fillAll<T>(value: T, values: Values, missing: string[] = []): T {
  if (typeof value === 'string') {
    const filled = interpolate(value, values);
    missing.push(...filled.missing);
    return filled.text as T;
  }
  if (Array.isArray(value)) return value.map((one) => fillAll(one, values, missing)) as T;
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, fillAll(one, values, missing)])) as T;
}

export const soleName = (text: unknown): string | undefined =>
  typeof text === 'string'
    ? (/^\$([A-Za-z_]\w*)$/.exec(text)?.[1] ?? /^\$\{([A-Za-z_]\w*)(?::?[-?][^${}]*)?\}$/.exec(text)?.[1])
    : undefined;

export const escapeDollar = (text: string) => text.replaceAll('$', '$$$$');
