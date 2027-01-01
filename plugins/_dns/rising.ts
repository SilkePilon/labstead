import type { Any } from '../_arr/api.ts';

export interface Bucket {
  time: number;
  queries: number;
  blocked: number;
}
interface Kept extends Bucket {
  sums: { queries: number; blocked: number };
}
type Counted = 'queries' | 'blocked';
const KEY = 'rising';

const gain = (before: number, now: number) => (now >= before ? now - before : now);

export async function rising(lab: Any, buckets: Bucket[]): Promise<{ queries: number; blocked: number }> {
  const kept = await lab.keep.get<Kept>(KEY);
  const last = buckets.reduce<Bucket | undefined>((a, b) => (a && a.time > b.time ? a : b), undefined);
  if (!last) return kept?.sums ?? { queries: 0, blocked: 0 };
  const sumOf = (field: Counted) =>
    buckets.reduce((sum, bucket) => {
      if (!kept || bucket.time > kept.time) return sum + bucket[field];
      return bucket.time === kept.time ? sum + gain(kept[field], bucket[field]) : sum;
    }, kept?.sums[field] ?? 0);
  const sums = { queries: sumOf('queries'), blocked: sumOf('blocked') };
  if (!kept || last.time >= kept.time) await lab.keep.set(KEY, { ...last, sums });
  return sums;
}

export function pastOf(buckets: Bucket[], field: string, size: number): [time: number, value: number][] {
  if (field !== 'queries' && field !== 'blocked') return [];
  const sorted = [...buckets].sort((a, b) => a.time - b.time);
  const first = sorted[0];
  if (!first) return [];
  let sum = 0;
  return [[first.time, 0], ...sorted.map((one): [number, number] => [one.time + size, (sum += one[field])])];
}
