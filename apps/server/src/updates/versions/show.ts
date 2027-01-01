import { parseTag } from './tag.ts';

const pad = (value: number) => String(value).padStart(2, '0');

export const showVersion = (tag: string): string => {
  const parsed = parseTag(tag);
  if (parsed.kind !== 'version') return tag;
  if (parsed.date) return parsed.numbers.slice(0, 3).map(pad).join('-');
  const main = new RegExp(`\\d+(\\.\\d+){${parsed.numbers.length - 1}}`).exec(tag)?.[0] ?? parsed.numbers.join('.');
  const { preview } = parsed;
  return preview ? `${main}-${preview.label}${preview.numbers.length ? `.${preview.numbers.join('.')}` : ''}` : main;
};
export const showDigest = (digest: string) => digest.replace(/^sha256:/, '').slice(0, 7);

export const showStep = (from: string, to: string): [installed: string, available: string] => {
  const short: [string, string] = [showVersion(from), showVersion(to)];
  return short[0] === short[1] ? [from.replace(/^v(?=\d)/, ''), to.replace(/^v(?=\d)/, '')] : short;
};
