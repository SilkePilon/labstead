import type { UpdateSize } from '@labstead/protocol';
import {
  compareCore,
  compareNumbers,
  compareParts,
  compareSystems,
  compareVersions,
  parseTag,
  type Version,
} from './tag.ts';

export interface PickInput {
  tag: string;
  tags: readonly string[];
  pre?: boolean;
  pin?: boolean;
  steps?: 'major' | 'minor';
  year?: number;
}
export interface Candidate {
  tag: string;
  size: UpdateSize;
  version: Version;
}
export interface Picked {
  small: Candidate[];
  major: Candidate[];
  floating: boolean;
}

const nothing: Picked = { small: [], major: [], floating: false };
const keys = (numbers: readonly number[]) => numbers.map((_, i) => numbers.slice(0, i + 1).join('.'));

const byYear = (installed: Version, versions: readonly Version[], year: number) => {
  const [first = 0, second] = installed.numbers;
  if (installed.date || (first >= 1990 && first <= year + 1)) return true;
  if (second === undefined || first < 17 || first > (year % 100) + 1) return false;
  if (installed.padded) return true;
  const months = new Map<number, Set<number>>();
  for (const { numbers, preview } of versions) {
    if (preview || numbers.length < 2 || numbers[0]! < 17 || numbers[0]! > (year % 100) + 1) continue;
    const seen = months.get(numbers[0]!) ?? new Set();
    months.set(numbers[0]!, seen.add(numbers[1]!));
  }
  const all = [...months.values()];
  return (
    all.every((seen) => [...seen].every((month) => month >= 1 && month <= 12)) && all.some((seen) => seen.size >= 8)
  );
};

const schemeOf = ([first = 0]: readonly number[]) =>
  first >= 1e5 ? 'serial' : first >= 1990 && first < 2100 ? 'year' : 'plain';
const sameScheme = (from: Version, to: Version) =>
  schemeOf(from.numbers) === schemeOf(to.numbers) || schemeOf(to.numbers) === 'year';

const sizeOf = (from: Version, to: Version, calendar: boolean): UpdateSize => {
  const a = from.numbers;
  const b = to.numbers;
  if (!compareCore(from, to)) return compareParts(from, to) ? 'minor' : 'build';
  const serial = a.length === 1 && a[0]! > 1e4;
  if (a[0] !== b[0]) return (calendar && b[0]! >= 17) || serial ? 'minor' : 'major';
  return (a[1] ?? 0) !== (b[1] ?? 0) ? 'minor' : 'patch';
};

const previewFits = (installed: Version, { preview, numbers }: Version, wanted: boolean) =>
  !preview ||
  wanted ||
  (installed.preview !== undefined &&
    !compareNumbers(installed.numbers, numbers) &&
    preview.label === installed.preview.label);

export const pick = ({
  tag,
  tags,
  pre = false,
  pin = false,
  steps,
  year = new Date().getFullYear(),
}: PickInput): Picked => {
  const installed = parseTag(tag);
  if (installed.kind !== 'version') return nothing;
  const family = tags.flatMap((one) => {
    const version = parseTag(one);
    return version.kind === 'version' && version.shape === installed.shape && version.date === installed.date
      ? [version]
      : [];
  });
  const longer = new Set(family.flatMap(({ numbers }) => keys(numbers).slice(0, -1)));
  const floats = ({ numbers }: Version) => longer.has(numbers.join('.'));
  const floating = floats(installed);
  const precise = installed.numbers.length;
  const fits = (version: Version) => {
    if (!previewFits(installed, version, pre)) return false;
    if (floating) return version.numbers.length === precise && !version.preview;
    return version.numbers.length === precise
      ? precise > 1 || !floats(version)
      : !floats(version) && version.numbers.length > 1;
  };
  const newer = family.filter(
    (version) => fits(version) && sameScheme(installed, version) && compareVersions(version, installed) > 0,
  );
  const calendar = byYear(installed, family, year);
  const best = new Map<string, Version>();
  const closeness = (version: Version) =>
    Number(version.lead === installed.lead) * 2 + Number(!compareSystems(version, installed));
  for (const version of newer) {
    const key = JSON.stringify([
      version.numbers,
      version.preview,
      version.extras.filter(({ kind }) => kind !== 'system'),
    ]);
    const other = best.get(key);
    const better = other ? closeness(version) - closeness(other) || compareSystems(version, other) : 1;
    if (better > 0) best.set(key, version);
  }
  const part = steps === 'minor' ? 2 : 1;
  const groupOf = ({ numbers }: Version) => numbers.slice(0, part);
  const further = [...best.values()].map(groupOf).filter((group) => compareNumbers(group, groupOf(installed)) > 0);
  const nearest = steps && further.sort(compareNumbers)[0];
  const list = [...best.values()]
    .filter((version) => !nearest || compareNumbers(groupOf(version), nearest) <= 0)
    .sort((a, b) => compareVersions(b, a))
    .map((version): Candidate => ({ tag: version.tag, version, size: sizeOf(installed, version, calendar) }));
  const small = list.filter(
    ({ size, version }) => size !== 'major' && !(pin && version.numbers[0] !== installed.numbers[0]),
  );
  const majors = pin ? [] : list.filter(({ size }) => size === 'major');
  return { small, major: majors, floating };
};
