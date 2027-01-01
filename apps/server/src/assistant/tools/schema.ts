import { z } from 'zod';

const spare = new Set([
  '$schema',
  'maxLength',
  'minLength',
  'maxItems',
  'minItems',
  'maximum',
  'minimum',
  'exclusiveMaximum',
  'exclusiveMinimum',
  'propertyNames',
]);
const lighten = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(lighten);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, one]) => !spare.has(key) || (one !== null && typeof one === 'object'))
      .map(([key, one]) => [key, lighten(one)]),
  );
};
export const lightSchema = (input: z.ZodType) => {
  const { propertyNames: _, ...schema } = lighten(z.toJSONSchema(input)) as Record<string, unknown>;
  return schema;
};
