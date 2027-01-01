import { z } from 'zod';

const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const repair = <T>(
  schema: z.ZodType<T>,
  value: unknown,
  fallback: T,
  path = '',
): { value: T; repaired: string[] } => {
  if (schema instanceof z.ZodObject && isPlain(value)) {
    const repaired: string[] = [];
    const safe = fallback as Record<string, unknown>;
    const entries = Object.entries(schema.shape).map(([key, part]) => {
      const at = path ? `${path}.${key}` : key;
      if (!Object.hasOwn(value, key)) return [key, safe[key]];
      const fixed = repair(part as z.ZodType<unknown>, value[key], safe[key], at);
      repaired.push(...fixed.repaired);
      return [key, fixed.value];
    });
    return { value: Object.fromEntries(entries) as T, repaired };
  }
  if (schema instanceof z.ZodRecord && isPlain(value)) {
    const good = Object.entries(value).filter(([key, one]) => schema.safeParse({ [key]: one }).success);
    const lost = Object.keys(value).filter((key) => !good.some(([name]) => name === key));
    return {
      value: { ...(fallback as object), ...Object.fromEntries(good) } as T,
      repaired: lost.map((key) => `${path}.${key}`),
    };
  }
  const read = schema.safeParse(value);
  return read.success ? { value: read.data, repaired: [] } : { value: fallback, repaired: [path || 'everything'] };
};
