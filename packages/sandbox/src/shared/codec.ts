import type { Part, Payload } from './protocol.ts';

export type Revive = (part: Part) => unknown;

function restore(value: unknown, mark: string, revived: unknown[]): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index++) value[index] = restore(value[index], mark, revived);
    return value;
  }
  const holder = value as Record<string, unknown>;
  const index = holder[mark];
  if (typeof index === 'number') {
    if (!(index in revived)) throw new TypeError('The message refers to a part that does not exist');
    return revived[index];
  }
  for (const key of Object.keys(holder)) holder[key] = restore(holder[key], mark, revived);
  return holder;
}

export function decode(payload: Payload, mark: string, parse: (text: string) => unknown, revive: Revive): unknown {
  const value = parse(payload.json);
  return payload.parts.length === 0 ? value : restore(value, mark, payload.parts.map(revive));
}
