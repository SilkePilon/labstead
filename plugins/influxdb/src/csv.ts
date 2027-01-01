export function readCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let isQuoted = false;
  for (let at = 0; at < text.length; at++) {
    const letter = text[at]!;
    if (isQuoted) {
      if (letter === '"' && text[at + 1] === '"') {
        cell += '"';
        at++;
      } else if (letter === '"') isQuoted = false;
      else cell += letter;
    } else if (letter === '"') isQuoted = true;
    else if (letter === ',') {
      row.push(cell);
      cell = '';
    } else if (letter === '\n') {
      rows.push([...row, cell.replace(/\r$/, '')]);
      row = [];
      cell = '';
    } else cell += letter;
  }
  if (cell !== '' || row.length > 0) rows.push([...row, cell]);
  return rows;
}

export interface Value {
  labels: Record<string, string>;
  value: number;
}
const isOwn = (name: string) => name === '' || name === 'result' || name === 'table' || name.startsWith('_');

export function lastValues(text: string): Value[] {
  const tables = new Map<string, Value>();
  let head: string[] | undefined;
  for (const row of readCsv(text)) {
    if (row.length <= 1) {
      head = undefined;
      continue;
    }
    if (row[0]?.startsWith('#')) continue;
    if (!head) {
      head = row;
      continue;
    }
    const cells = Object.fromEntries(head.map((name, at) => [name, row[at] ?? '']));
    if (cells.error) throw new Error(cells.error);
    const value = Number(cells._value);
    if (cells._value === undefined || cells._value === '' || Number.isNaN(value)) continue;
    const labels = Object.fromEntries(Object.entries(cells).filter(([name]) => !isOwn(name)));
    tables.set(`${head.join()} ${cells.result} ${cells.table}`, { labels, value });
  }
  return [...tables.values()];
}
