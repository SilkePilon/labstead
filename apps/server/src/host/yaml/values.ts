import { isDeepStrictEqual } from 'node:util';
import { isMatch, type Match, type Path } from './locate.ts';

export type Plain = null | boolean | number | string | Plain[] | { [key: string]: Plain };

export const isObject = (value: unknown): value is Record<string, Plain> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const start = (match: Match): Record<string, Plain> => {
  const entry: Record<string, Plain> = {};
  for (const [name, value] of Object.entries(match)) {
    let at = entry;
    const keys = name.split('.');
    for (const key of keys.slice(0, -1)) at = (at[key] ??= {}) as Record<string, Plain>;
    at[keys.at(-1)!] = value;
  }
  return entry;
};

export const withMatch = (match: Match, value: Plain): Plain =>
  isObject(value) ? { ...start(match), ...value } : value;

export function nest(path: Path, value: Plain): Plain {
  const [first, ...rest] = path;
  if (first === undefined) return value;
  const inner = nest(rest, value);
  if (isMatch(first)) return [withMatch(first, inner)];
  return typeof first === 'number' ? [inner] : { [first]: inner };
}

export type Step =
  | { do: 'set'; path: Path; value: Plain }
  | { do: 'remove'; path: Path }
  | { do: 'insert'; path: Path; at: number; value: Plain };

export function difference(before: Plain, after: Plain, path: Path): Step[] {
  if (isDeepStrictEqual(before, after)) return [];
  if (isObject(before) && isObject(after) && Object.keys(before).length > 0 && Object.keys(after).length > 0) {
    const gone = Object.keys(before).filter((key) => !Object.hasOwn(after, key));
    const steps = Object.entries(after).flatMap(([key, value]): Step[] =>
      Object.hasOwn(before, key)
        ? difference(before[key]!, value, [...path, key])
        : [{ do: 'set', path: [...path, key], value }],
    );
    return [...steps, ...gone.map((key): Step => ({ do: 'remove', path: [...path, key] }))];
  }
  if (Array.isArray(before) && Array.isArray(after) && before.length > 0 && after.length > 0)
    return listDifference(before, after, path);
  return [{ do: 'set', path, value: after }];
}

function listDifference(before: Plain[], after: Plain[], path: Path): Step[] {
  const shortest = Math.min(before.length, after.length);
  let head = 0;
  while (head < shortest && isDeepStrictEqual(before[head], after[head])) head++;
  let tail = 0;
  while (tail < shortest - head && isDeepStrictEqual(before.at(-1 - tail), after.at(-1 - tail))) tail++;
  const old = before.length - head - tail;
  const fresh = after.length - head - tail;
  const both = Math.min(old, fresh);
  const steps: Step[] = [];
  for (let index = head; index < head + both; index++)
    steps.push(...difference(before[index]!, after[index]!, [...path, index]));
  for (let index = head + old - 1; index >= head + both; index--) steps.push({ do: 'remove', path: [...path, index] });
  for (let index = head + both; index < head + fresh; index++)
    steps.push({ do: 'insert', path, at: index, value: after[index]! });
  return steps;
}
