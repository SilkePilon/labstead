import type { FieldInfo } from '@labstead/sdk';
import { asText, readText, type Value } from './values';

export type Row = Record<string, Exclude<Value, null>>;
export type RowText = Record<string, string>;
type Fields = Record<string, FieldInfo>;

export const isBlank = (row: RowText, fields: Fields) =>
  Object.entries(fields).every(([id, { hidden }]) => hidden || !row[id]?.trim());

export const textOfRows = (value: unknown, fields: Fields): RowText[] =>
  (Array.isArray(value) ? (value as Record<string, unknown>[]) : []).map((row) =>
    Object.fromEntries(Object.keys(fields).map((id) => [id, asText(row[id])])),
  );

export const isComplete = (row: RowText, fields: Fields) =>
  Object.entries(fields).every(([id, { optional, hidden }]) => optional || hidden || Boolean(row[id]?.trim()));

export function readRows(rows: RowText[], fields: Fields): Row[] {
  return rows
    .filter((row) => !isBlank(row, fields))
    .map((row) =>
      Object.fromEntries(
        Object.entries(fields).flatMap(([id, info]) => {
          const text = row[id]?.trim() ?? '';
          const value = text === '' && (info.optional || info.hidden) ? null : readText(text, info);
          return value === null ? [] : [[id, value]];
        }),
      ),
    );
}
