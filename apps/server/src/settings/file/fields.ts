import type { Json } from '@labstead/sdk';

export interface Field<T = any> {
  write(value: T): Json;
  read(value: Json): T;
}
const textOf = (value: Json) =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : undefined;

export const flag: Field<boolean> = {
  write: (value) => (value ? 'on' : 'off'),
  read(value) {
    if (value === true || value === 'on') return true;
    if (value === false || value === 'off') return false;
    throw new Error('Use on, off');
  },
};
export const text = (longest: number): Field<string> => ({
  write: (value) => value,
  read(value) {
    const read = textOf(value);
    if (!read) throw new Error('Enter a text');
    if (read.length > longest) throw new Error(`Use ${longest} characters or fewer`);
    return read;
  },
});
export const one = <T extends string | number>(names: Record<string, T>): Field<T> => ({
  write: (value) => {
    const name = Object.keys(names).find((key) => names[key] === value)!;
    return typeof value === 'number' && String(value) === name ? value : name;
  },
  read(value) {
    const name = textOf(value);
    if (name === undefined || !Object.hasOwn(names, name)) throw new Error(`Use ${Object.keys(names).join(', ')}`);
    return names[name]!;
  },
});
export const amount = (low: number, high: number): Field<number> => ({
  write: (value) => value,
  read(value) {
    if (typeof value !== 'number' || value < low || value > high)
      throw new Error(`Use a number from ${low} to ${high}`);
    return value;
  },
});
export const orOff = <T>(field: Field<T>): Field<T | null> => ({
  write: (value) => (value === null ? 'off' : field.write(value)),
  read: (value) => (value === 'off' || value === false ? null : field.read(value)),
});
export const color: Field<string> = {
  write: (value) => value,
  read(value) {
    if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error('Use a color like "#a8c8ff"');
    return value;
  },
};
export const hours: Field<{ from: string; to: string }> = {
  write: ({ from, to }) => `${from} to ${to}`,
  read(value) {
    const [, from, to] =
      /^((?:[01]\d|2[0-3]):[0-5]\d)\s*(?:to|-)\s*((?:[01]\d|2[0-3]):[0-5]\d)$/.exec(String(value)) ?? [];
    if (!from || !to) throw new Error('Use hours like 23:00 to 07:00');
    return { from, to };
  },
};
export const list = (known: () => string[] | null, what: string): Field<string[]> => ({
  write: (value) => value.join(', ') || 'off',
  read(value) {
    const items = (
      Array.isArray(value) ? value.map(String) : value === 'off' || value === false ? [] : String(value).split(',')
    )
      .map((item) => item.trim())
      .filter(Boolean);
    const names = known();
    const wrong = names && items.find((item) => !names.includes(item));
    if (wrong) throw new Error(`Unknown ${what} “${wrong}”`);
    return [...new Set(items)];
  },
});
