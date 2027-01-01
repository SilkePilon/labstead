import type { FieldInfo } from '../fields.ts';
import type { Kind } from '../kind.ts';
import { either, type Problem, Report } from './problem.ts';

const common: Record<string, FieldInfo> = {
  id: { type: 'text' },
  name: { type: 'text' },
  link: { type: 'link', optional: true },
  logo: { type: 'logo', optional: true },
  app: { type: 'ref', optional: true },
  machine: { type: 'ref', optional: true },
  cannot: { type: 'texts', optional: true },
};
const YEAR_2001 = 1e12;
const positive = new Set(['count', 'bytes', 'rate', 'duration', 'percent', 'time']);

const isText = (value: unknown) => typeof value === 'string';
const isTexts = (value: unknown) => Array.isArray(value) && value.every(isText);

function wrongNumber(field: FieldInfo, value: unknown): string | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return `is ${JSON.stringify(value)}, not a number`;
  if (positive.has(field.type) && value < 0) return `is ${value}, below 0`;
  if (field.type === 'percent' && value > 100) return `is ${value}, above 100`;
  if (field.type === 'time' && value < YEAR_2001)
    return `is ${value}, which looks like seconds. Times are milliseconds`;
  return undefined;
}

function wrong(field: FieldInfo, value: unknown): string | undefined {
  switch (field.type) {
    case 'flag':
      return typeof value === 'boolean' ? undefined : `is ${JSON.stringify(value)}, not true or false`;
    case 'state':
    case 'choice': {
      const known = Object.keys(field.states ?? field.choices ?? {});
      return known.includes(value as string) ? undefined : `is ${JSON.stringify(value)}. ${either(known)}`;
    }
    case 'choices': {
      const known = Object.keys(field.choices ?? {});
      const odd = isTexts(value) ? (value as string[]).filter((one) => !known.includes(one)) : [value];
      return odd.length === 0 ? undefined : `has ${JSON.stringify(odd)}. ${either(known)}`;
    }
    case 'texts':
    case 'addresses':
    case 'refs':
      return isTexts(value) ? undefined : 'is not a list of texts';
    case 'rows':
    case 'points':
      return Array.isArray(value) ? undefined : 'is not a list';
    case 'link':
      return isText(value) && /^(https?|ssh|git):\/\//.test(value as string)
        ? undefined
        : `is ${JSON.stringify(value)}, not a full link`;
    case 'text':
    case 'address':
    case 'logo':
    case 'version':
    case 'secret':
    case 'ref':
      return isText(value) ? undefined : `is ${JSON.stringify(value)}, not a text`;
    default:
      return wrongNumber(field, value);
  }
}

function checkValues(
  report: Report,
  where: string,
  values: Record<string, unknown>,
  fields: Record<string, FieldInfo>,
): void {
  for (const key of Object.keys(values)) {
    if (!(key in fields) && values[key] !== undefined)
      report.warn(`${where}.${key}`, 'This field does not exist and is dropped');
  }
  for (const [key, field] of Object.entries(fields)) {
    const value = values[key];
    if (value === undefined || value === null) {
      if (!field.optional) report.error(`${where}.${key}`, 'The value is missing');
      continue;
    }
    const problem = wrong(field, value);
    if (problem) report.error(`${where}.${key}`, `The value ${problem}`);
    else if (field.type === 'rows') {
      for (const [index, row] of (value as Record<string, unknown>[]).entries()) {
        checkValues(report, `${where}.${key}.${index}`, row, field.fields ?? {});
      }
    }
  }
}

export function checkItems(kind: Kind, items: readonly unknown[], options: { details?: boolean } = {}): Problem[] {
  const report = new Report();
  const ids = new Set<string>();
  const fields = { ...common, ...(kind.fields as Record<string, FieldInfo>) };
  const loose = Object.fromEntries(
    Object.entries(fields).map(([key, field]) => [key, key === 'id' ? field : { ...field, optional: true }]),
  );
  for (const [index, item] of items.entries()) {
    if (item === null || typeof item !== 'object') {
      report.error(`${kind.id}.${index}`, 'This is not an item');
      continue;
    }
    const values = item as Record<string, unknown>;
    const where = `${kind.id}.${values.id ?? index}`;
    if (values.id === '') report.error(where, 'The id is empty');
    if (ids.has(String(values.id))) report.error(where, 'Two items have this id');
    ids.add(String(values.id));
    checkValues(report, where, values, options.details ? loose : fields);
  }
  if (kind.single && items.length > 1)
    report.error(kind.id, `There are ${items.length} items, but ${kind.name} is one thing`);
  return report.problems;
}
