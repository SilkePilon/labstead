import { prove } from './prove.ts';
import { remove } from './remove.ts';
import { shared } from './shared.ts';
import { survey } from './survey.ts';
import { walk } from './walk.ts';

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;
const parts = { survey, walk, prove, remove };

export const command = 'exec sh -s';
export const scriptFor = (part: keyof typeof parts, token: string, values: Record<string, string | number> = {}) =>
  [
    ...Object.entries({ TOKEN: token, ...values }).map(([name, value]) => `${name}=${quote(String(value))}`),
    shared,
    parts[part],
    `${part} </dev/null`,
    '',
  ].join('\n');

export const isPlain = (path: string) => path.startsWith('/') && !/[\t\n\r\0\uFFFD]/.test(path);
