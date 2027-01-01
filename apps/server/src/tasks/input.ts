import { type FieldInfo, type Json, labelOf } from '@labstead/sdk';
import { cleanValue } from '../items/clean.ts';
import { Problem } from '../problem.ts';

const isEmpty = (value: unknown) => value === undefined || value === null || value === '';

function check(field: FieldInfo, value: Json): { value?: Json; fault?: string } {
  let fault: string | undefined;
  const plain = field.type === 'secret' ? { ...field, type: 'text' as const } : field;
  const clean = cleanValue(value, plain, '', (_where, what) => {
    fault ??= what.replace(/, got .*$/, '');
  });
  if (fault !== undefined || clean === undefined) return { fault: fault ?? 'is not correct' };
  const number = typeof value === 'string' && typeof clean === 'number' ? Number(value) : value;
  if (typeof clean === 'number') {
    const given = typeof number === 'number' ? number : clean;
    if (field.min !== undefined && given < field.min) return { fault: `must be at least ${field.min}` };
    if (field.max !== undefined && given > field.max) return { fault: `must be at most ${field.max}` };
  }
  return { value: clean };
}

export function cleanInput(
  fields: Record<string, FieldInfo>,
  given: Record<string, unknown>,
  { partial = false }: { partial?: boolean } = {},
): Record<string, Json> {
  const cleaned: Record<string, Json> = {};
  const faults: Record<string, string> = {};
  for (const [name, field] of Object.entries(fields)) {
    const label = labelOf(name, field);
    const raw = given[name];
    if (isEmpty(raw)) {
      if (partial) {
        if (raw === null || raw === '') cleaned[name] = (field.default ?? null) as Json;
      } else if (field.default !== undefined) cleaned[name] = field.default;
      else if (!field.optional) faults[name] = `${label} is missing`;
      continue;
    }
    const { value, fault } = check(field, raw as Json);
    if (fault !== undefined) faults[name] = `${label} ${fault}`;
    else cleaned[name] = value!;
  }
  const [first] = Object.values(faults);
  if (first !== undefined) throw new Problem(422, 'input', first, { fields: faults });
  return cleaned;
}

export const hideSecrets = (fields: Record<string, FieldInfo>, input: Record<string, Json>): Record<string, Json> =>
  Object.fromEntries(
    Object.entries(input).map(([name, value]) => [name, fields[name]?.type === 'secret' ? '••••••' : value]),
  );
