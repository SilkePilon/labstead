import { stripVTControlCharacters, styleText } from 'node:util';

export type Color = Parameters<typeof styleText>[0];

export const paint = (color: Color, text: string) => styleText(color, text, { stream: process.stdout });
export const line = (text = '') => process.stdout.write(`${text}\n`);

export const size = (bytes: number) =>
  bytes < 1e6 ? `${(bytes / 1e3).toFixed(0)} KB` : `${(bytes / 1e6).toFixed(bytes < 1e7 ? 2 : 1)} MB`;
export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export const table = (rows: string[][]) => {
  const width = (cell: string) => stripVTControlCharacters(cell).length;
  const widths = rows[0]!.map((_, column) => Math.max(...rows.map((row) => width(row[column]!))));
  for (const row of rows) {
    line(`  ${row.map((cell, column) => pad(cell, widths[column]! - width(cell), column > 0)).join('  ')}`);
  }
};
const pad = (cell: string, by: number, right: boolean) => (right ? ' '.repeat(by) + cell : cell + ' '.repeat(by));
