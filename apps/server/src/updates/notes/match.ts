import { compareNumbers, parseTag, type Version } from '../versions/tag.ts';

export interface Release {
  tag: string;
  at: number | null;
  preview: boolean;
  link?: string;
  body: string;
}
export interface Named {
  prefix: string;
  version: Version;
}

export const readRelease = (tag: string): Named | undefined => {
  const start = tag.search(/(?<![\d.])v?\d+(\.\d+)+|RELEASE\.\d{4}|(?<![\w.])v?\d+(?=$|[-_+])/);
  if (start < 0) return undefined;
  const version = parseTag(tag.slice(start));
  return version.kind === 'version' ? { prefix: tag.slice(0, start).toLowerCase(), version } : undefined;
};

const head = (release: readonly number[], image: readonly number[]) =>
  compareNumbers(release.slice(0, image.length), image);
const plain = (prefix: string, repo: string) => {
  const word = prefix.replace(/[-_@/]+$/, '');
  return Number(!word) * 4 + Number(word === repo) * 3 + Number(word === 'release' || word === 'version') * 2;
};

export const between = <R extends Pick<Release, 'tag' | 'preview'>>(
  releases: readonly R[],
  from: readonly number[],
  to: readonly number[],
  repo = '',
  pre = false,
): R[] => {
  const named = releases.flatMap((release) => {
    const found = readRelease(release.tag);
    return found ? [{ release, ...found }] : [];
  });
  const exact = named
    .filter(({ version }) => !head(version.numbers, to))
    .sort(
      (a, b) => plain(b.prefix, repo) - plain(a.prefix, repo) || Number(a.release.preview) - Number(b.release.preview),
    );
  const prefix = exact[0]?.prefix;
  if (prefix === undefined) return [];
  const last = exact
    .filter((one) => one.prefix === prefix)
    .every(({ release, version }) => release.preview || version.preview);
  const seen = new Set<string>();
  return named
    .filter(
      (one) =>
        one.prefix === prefix &&
        head(one.version.numbers, to) <= 0 &&
        head(one.version.numbers, from) > 0 &&
        (pre || last || (!one.release.preview && !one.version.preview)),
    )
    .sort((a, b) => compareNumbers(b.version.numbers, a.version.numbers))
    .filter(({ version }) => {
      const key = version.numbers.join('.') + (version.preview ? version.tag : '');
      return !seen.has(key) && seen.add(key);
    })
    .map(({ release }) => release);
};
