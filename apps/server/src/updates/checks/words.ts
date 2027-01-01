export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
export const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const steps: [limit: number, size: number, name: string][] = [
  [90_000, 1000, 'second'],
  [5_400_000, 60_000, 'minute'],
  [Number.POSITIVE_INFINITY, 3_600_000, 'hour'],
];
export const about = (time: number) => {
  const [, size, name] = steps.find(([limit]) => time < limit)!;
  const count = Math.max(1, Math.round(time / size));
  return `About ${plural(name === 'second' && count > 10 ? Math.round(count / 10) * 10 : count, name)}`;
};
export const sizeText = (bytes: number) => {
  const mega = bytes / 1e6;
  if (mega < 1) return `${Math.max(1, Math.round(bytes / 1e3))} kB`;
  return mega < 1000 ? `${Math.round(mega)} MB` : `${(mega / 1000).toFixed(1)} GB`;
};
export const median = (list: readonly number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
export const listText = (list: readonly string[]) =>
  list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
