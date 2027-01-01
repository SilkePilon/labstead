import { parse } from 'yaml';
import { Unreadable } from '../types.ts';

export type Row = Record<string, unknown>;

const decoder = new TextDecoder();
export const textOf = (data: Uint8Array | undefined): string | undefined => (data ? decoder.decode(data) : undefined);

export const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
export const rowOf = (value: unknown): Row => (isRow(value) ? value : {});
export const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
export const wordOf = (value: unknown): string | undefined => {
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
};
export const wordsOf = (value: unknown): string[] =>
  (Array.isArray(value) ? value : []).map(wordOf).filter((word) => word !== undefined);
export const numberOf = (value: unknown): number | undefined => {
  const number = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : undefined;
};
export const isOn = (value: unknown): boolean => value === true || value === 1 || value === 'true' || value === '1';

const reasonOf = (error: unknown) => (error instanceof Error ? error.message.split('\n')[0] : String(error));

export function readYaml(text: string | undefined, name: string): unknown {
  if (!text?.trim()) return undefined;
  try {
    return parse(text, { logLevel: 'silent', maxAliasCount: 200 });
  } catch (error) {
    throw new Unreadable(`${name} is not valid YAML: ${reasonOf(error)}`);
  }
}

export function readJson(text: string | undefined, name: string): unknown {
  if (!text?.trim()) return undefined;
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Unreadable(`${name} is not valid JSON: ${reasonOf(error)}`);
  }
}

const units: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86_400 };
export function secondsOf(value: unknown): number | undefined {
  const plain = numberOf(value);
  if (plain !== undefined) return plain;
  const [, amount, unit] = /^(\d+)\s*([smhd])$/.exec(wordOf(value) ?? '') ?? [];
  return amount ? Number(amount) * units[unit!]! : undefined;
}
