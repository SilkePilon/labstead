const ends = [/-[0-9a-f]{6,10}-[a-z0-9]{5}$/, /-[0-9a-f]{16,}$/, /-[bcdfghjklmnpqrstvwxz2456789]{5}$/, /[-_]\d+$/];
export const baseOf = (name: string) => {
  const short = ends.reduce<string | undefined>(
    (found, end) => found ?? (end.test(name) ? name.replace(end, '') : undefined),
    undefined,
  );
  return short || name;
};

export function shortNames(names: readonly string[]): Map<string, string> {
  const bases = new Map(names.map((name) => [name, baseOf(name)]));
  const all = [...new Set(bases.values())];
  let shared = '';
  if (all.length > 1) {
    const words = all.map((name) => name.split(/[-_]/));
    const most = Math.min(...words.map(({ length }) => length));
    let same = 0;
    while (same < most && words.every((one) => one[same] === words[0]![same])) same++;
    shared = words[0]!.slice(0, same).join('-');
  }
  const cut = (base: string) => (shared && base.length > shared.length ? base.slice(shared.length + 1) : base);
  const counts = new Map<string, number>();
  for (const base of bases.values()) counts.set(base, (counts.get(base) ?? 0) + 1);
  return new Map(
    [...bases].map(([name, base]) => [
      name,
      counts.get(base)! > 1
        ? `${cut(base)} ${name
            .slice(base.length + 1)
            .split('-')
            .at(-1)}`
        : cut(base),
    ]),
  );
}
