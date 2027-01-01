import type { Call } from '../../packages/protocol/src/index.ts';

export interface Row {
  name: string;
  type: string;
  required: boolean;
  notes: string;
}
interface Schema {
  type?: string | string[];
  const?: unknown;
  enum?: unknown[];
  anyOf?: Schema[];
  items?: Schema | false;
  prefixItems?: Schema[];
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: Schema | boolean;
  default?: unknown;
  format?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
}
const WIDE = Number.MAX_SAFE_INTEGER;
const isGroup = (schema: Schema) => Boolean(schema.properties);
const typeOf = (schema: Schema): string => {
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  if (schema.enum) return schema.enum.map((one) => JSON.stringify(one)).join(' | ');
  if (schema.anyOf) return schema.anyOf.map(typeOf).join(' | ');
  if (schema.prefixItems) return `[${schema.prefixItems.map(typeOf).join(', ')}]`;
  if (schema.type === 'array') {
    const inner = schema.items ? typeOf(schema.items) : 'any';
    return inner.includes(' | ') ? `(${inner})[]` : `${inner}[]`;
  }
  if (isGroup(schema)) return 'object';
  if (schema.type === 'object') {
    const value = typeof schema.additionalProperties === 'object' ? typeOf(schema.additionalProperties) : 'any';
    return `{ name: ${value} }`;
  }
  const names = [schema.type ?? 'any'].flat().map((name) => (name === 'integer' ? 'number' : name));
  return names.join(' | ');
};
const range = (low: number | undefined, high: number | undefined, unit: string) => {
  const from = low !== undefined && low > -WIDE && !(unit && low <= 0) ? low : undefined;
  const to = high !== undefined && high < WIDE ? high : undefined;
  if (from !== undefined && to !== undefined) return `${from} to ${to}${unit}`;
  if (to !== undefined) return `At most ${to}${unit}`;
  return from === undefined ? '' : `At least ${from}${unit}`;
};
const notesOf = (schema: Schema): string => {
  const parts = [
    range(schema.minLength, schema.maxLength, ' characters'),
    range(schema.minimum, schema.maximum, ''),
    range(schema.minItems, schema.maxItems, ' entries'),
    schema.type === 'integer' ? 'Whole number' : '',
    schema.format === 'email' ? 'Mail address' : schema.format === 'uri' ? 'Web address' : '',
    schema.default === undefined ? '' : `Default ${JSON.stringify(schema.default)}`,
  ];
  return parts.filter(Boolean).join('. ');
};
const innerOf = (schema: Schema): [suffix: string, inner: Schema] | undefined => {
  if (isGroup(schema)) return ['', schema];
  if (schema.type === 'array' && schema.items && isGroup(schema.items)) return ['[]', schema.items];
  const group = schema.anyOf?.find(isGroup);
  return group && ['', group];
};
const rowsOf = (schema: Schema, before: string): Row[] =>
  Object.entries(schema.properties ?? {}).flatMap(([key, one]) => {
    const name = before + key;
    const inner = innerOf(one);
    const row = { name, type: typeOf(one), required: Boolean(schema.required?.includes(key)), notes: notesOf(one) };
    return [row, ...(inner ? rowsOf(inner[1], `${name}${inner[0]}.`) : [])];
  });

export const inputRows = (input: Call['input']): Row[] => {
  const schema = input.toJSONSchema({ io: 'input', unrepresentable: 'any' }) as Schema;
  return rowsOf(isGroup(schema) ? schema : (schema.anyOf?.find(isGroup) ?? {}), '');
};
