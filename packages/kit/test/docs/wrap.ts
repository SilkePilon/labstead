import * as sdk from '@labstead/sdk';
import type { Example } from './pages.ts';

const known = new Set(Object.keys(sdk));
const wordsOf = (text: string) => new Set(text.match(/[A-Za-z_]\w*/g) ?? []);
export const topKeys = (text: string) => new Set([...text.matchAll(/^(\w+):/gm)].map(([, key]) => key!));

const basis: Record<string, string> = {
  id: "'example'",
  name: "'Example'",
  what: "'An example'",
  about: "'An example from the documentation.'",
  group: "'Other'",
  icon: "'box'",
  provides: 'standardKinds',
  collect: "{ example: { every: '1m', run: async () => ({}) } }",
  connect:
    "{ fields: { address: { type: 'address' }, user: { type: 'text', optional: true }, key: { type: 'secret' } }, test: async () => {} }",
  settings: "{ days: { type: 'count', default: 7 }, deep: { type: 'flag', default: false } }",
};

const importOf = (text: string, declared = '') => {
  const taken = wordsOf(declared);
  const used = [...wordsOf(text)]
    .filter((word) => !taken.has(word))
    .filter((word) => known.has(word) && !new RegExp(`\\b(const|function) ${word}\\b`).test(text));
  return `import { ${[...new Set(['definePlugin', ...used])].join(', ')} } from '@labstead/sdk';`;
};

export const isWhole = ({ text }: Example) => /export default\b/.test(text);

export function wrapPart({ text }: Example): string {
  const own = topKeys(text);
  const rest = Object.entries(basis)
    .filter(([key]) => !own.has(key))
    .map(([key, value]) => `  ${key}: ${value},`);
  const body = `export default definePlugin({\n${rest.join('\n')}\n${text}\n});\n`;
  return `${importOf(body)}\n${body}`;
}

export function wrapLab({ text }: Example): string {
  const declared = [...text.matchAll(/^import .*$/gm)].map(([line]) => line);
  const body = text.replaceAll(/^import .*$\n?/gm, '');
  const types = "import type { Item, Lab } from '@labstead/sdk';";
  const values = importOf(body, declared.join('\n'))
    .replace('definePlugin, ', '')
    .replace(/\{ definePlugin \}/, '{}');
  const head = 'export async function example(lab: Lab, item: Item, input: Record<string, never>) {';
  return [types, values, ...declared, head, body, '  void [item, input];', '}', ''].join('\n');
}
