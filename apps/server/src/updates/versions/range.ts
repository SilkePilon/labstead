import { compareNumbers } from './tag.ts';

type Triple = [number, number, number];
const read = (text: string): { at: Triple; given: number } | undefined => {
  const found = /^v?(\d+)(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?/.exec(text.trim());
  if (!found) return undefined;
  const parts = found
    .slice(1, 4)
    .filter((part) => part !== undefined && /^\d+$/.test(part))
    .map(Number);
  return { at: [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0], given: parts.length };
};
const after = ([a, b, c]: Triple, part: number): Triple =>
  part === 0 ? [a + 1, 0, 0] : part === 1 ? [a, b + 1, 0] : [a, b, c + 1];

const holds = (rule: string, version: Triple): boolean => {
  if (/^[xX*]$/.test(rule) || !rule) return true;
  const [, sign = '', rest = ''] = /^(>=|<=|>|<|=|!=|\^|~>?)?\s*(.+)$/.exec(rule) ?? [];
  const wanted = read(rest);
  if (!wanted) return true;
  const { at, given } = wanted;
  const order = compareNumbers(version, at);
  const below = (limit: Triple) => order >= 0 && compareNumbers(version, limit) < 0;
  if (sign === '>=') return order >= 0;
  if (sign === '>') return given < 3 ? compareNumbers(version, after(at, given - 1)) >= 0 : order > 0;
  if (sign === '<') return order < 0;
  if (sign === '<=') return given < 3 ? compareNumbers(version, after(at, given - 1)) < 0 : order <= 0;
  if (sign === '!=') return order !== 0;
  if (sign === '^') return below(after(at, at[0] > 0 || given === 1 ? 0 : at[1] > 0 || given === 2 ? 1 : 2));
  if (sign.startsWith('~')) return below(after(at, given === 1 ? 0 : 1));
  return given < 3 ? below(after(at, given - 1)) : order === 0;
};

export const inRange = (version: string, range: string) => {
  const found = read(version);
  if (!found) return true;
  return range.split('||').some((either) => {
    const spaced = either.replace(/(\S+)\s+-\s+(\S+)/g, '>=$1 <=$2').replace(/([<>=~^!]+)\s+/g, '$1');
    return spaced
      .split(/[\s,]+/)
      .filter(Boolean)
      .every((rule) => holds(rule, found.at));
  });
};
