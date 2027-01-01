import type { Json } from '@labstead/sdk';
import type { FileSection } from '../core.ts';
import type { Store } from './store.ts';
import type { OwnNames } from './types.ts';

const LONGEST_NAME = 60;
const keyOf = (id: string) => (id.startsWith('app/') ? id.slice(4) : id);

const write = ({ name, logo, hidden }: OwnNames) => {
  const options = [logo, hidden && 'hidden'].filter(Boolean).join(', ');
  return [name, options && `(${options})`].filter(Boolean).join(' ');
};
function read(text: string): OwnNames {
  const [, name = '', options = ''] = /^(.*?)\s*(?:\(([\w ,./:-]+)\))?$/.exec(text.trim()) ?? [];
  const words = options
    .split(',')
    .map((word) => word.trim())
    .filter(Boolean);
  const logos = words.filter((word) => word !== 'hidden');
  if (logos.length > 1) throw new Error('Use “Name (logo, hidden)”');
  if (name.length > LONGEST_NAME) throw new Error(`Use ${LONGEST_NAME} characters or fewer`);
  return {
    ...(name ? { name } : {}),
    ...(logos[0] ? { logo: logos[0] } : {}),
    ...(words.includes('hidden') ? { hidden: true } : {}),
  };
}

export const namesSection = (store: Store, tell: (kind: string, id: string) => void): FileSection => {
  const current = () => new Map(store.own().map(({ id, ...own }) => [keyOf(id), write(own)]));
  const split = (key: string): [kind: string, id: string] => {
    const [first = '', ...rest] = key.split('/');
    return rest.length > 0 ? [first, rest.join('/')] : ['app', first];
  };
  return {
    key: 'names',
    write() {
      const names = current();
      return names.size === 0 ? undefined : Object.fromEntries(names);
    },
    read(value: Json | undefined, line) {
      if (value === undefined) return { faults: [], changes: [], apply() {} };
      if (value === null || typeof value !== 'object' || Array.isArray(value))
        return { faults: [{ line: line('names'), text: 'Expected names below “names”' }], changes: [], apply() {} };
      const faults: { line: number; text: string }[] = [];
      const changes: string[] = [];
      const wanted = new Map<string, OwnNames>();
      const before = current();
      for (const [key, one] of Object.entries(value)) {
        try {
          const [kind, id] = split(key);
          if (!store.knows(kind, id)) throw new Error(`Unknown item “${key}”`);
          const own = read(String(one ?? ''));
          if (write(own) === before.get(key)) continue;
          wanted.set(key, own);
          changes.push(`${key}: ${before.get(key) ?? 'none'} to ${write(own) || 'none'}`);
        } catch (error) {
          faults.push({ line: line('names', key), text: error instanceof Error ? error.message : String(error) });
        }
      }
      for (const [key, text] of before) {
        if (key in value) continue;
        wanted.set(key, {});
        changes.push(`${key}: ${text} to none`);
      }
      return {
        faults,
        changes,
        apply() {
          for (const [key, { name = null, logo = null, hidden = false }] of wanted) {
            const [kind, id] = split(key);
            store.items.rename(kind, id, { name, logo, hidden });
            tell(kind, id);
          }
        },
      };
    },
  };
};
