import type { Lab } from '@labstead/sdk';

export type Any = Lab<any, any, any>;
export type Row = Record<string, any>;

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const MONTH = 30 * DAY;

export const timeOf = (text: unknown) => {
  const time = typeof text === 'string' ? Date.parse(text) : Number.NaN;
  return time > 1e11 ? time : undefined;
};

export const secondsOf = (value: unknown) => {
  const seconds = Number(value);
  return seconds > 0 ? seconds * 1000 : undefined;
};

export const pageAt = (lab: Any, path: string) => {
  const address = String(lab.config.address);
  return `${/^https?:\/\//.test(address) ? '' : 'http://'}${address.replace(/\/+$/, '')}${path}`;
};

export const many = (count: number, one: string, more = `${one}s`) => `${count} ${count === 1 ? one : more}`;

export const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const sumOf = (values: number[]) => values.reduce((sum, value) => sum + value, 0);

export const listOf = <T = Row>(value: T | T[] | null | undefined): T[] =>
  Array.isArray(value) ? value : value === null || value === undefined ? [] : [value];
