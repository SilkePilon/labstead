import type { FieldInfo } from '@labstead/sdk';
import { expect, it } from 'vitest';
import { isBlank, isComplete, readRows, textOfRows } from '../src/plugins/row-values';

const fields: Record<string, FieldInfo> = {
  name: { type: 'text' },
  query: { type: 'text' },
  most: { type: 'number', optional: true, min: 1 },
  app: { type: 'text', optional: true, hidden: true },
};

it('shows saved rows as text and reads them back unchanged', () => {
  const saved = [
    { name: 'Solar', query: 'sum(solar)', most: 3, app: 'x' },
    { name: 'Wind', query: 'wind' },
  ];
  const text = textOfRows(saved, fields);
  expect(text[1]).toEqual({ name: 'Wind', query: 'wind', most: '', app: '' });
  expect(readRows(text, fields)).toEqual(saved);
  expect(textOfRows(undefined, fields)).toEqual([]);
});

it('drops empty rows and knows which ones are complete', () => {
  expect(readRows([{}, { name: ' ', app: 'x' }, { name: ' A ', query: 'b' }], fields)).toEqual([
    { name: 'A', query: 'b' },
  ]);
  expect([isBlank({}, fields), isBlank({ app: 'x' }, fields), isBlank({ name: 'A' }, fields)]).toEqual([
    true,
    true,
    false,
  ]);
  expect(isComplete({ name: 'A' }, fields)).toBe(false);
  expect(isComplete({ name: 'A', query: 'b' }, fields)).toBe(true);
});

it('says which value is wrong', () => {
  expect(() => readRows([{ name: 'A', query: 'b', most: 'many' }], fields)).toThrow('needs a number');
  expect(() => readRows([{ name: 'A', query: 'b', most: '0' }], fields)).toThrow('starts at 1');
});
