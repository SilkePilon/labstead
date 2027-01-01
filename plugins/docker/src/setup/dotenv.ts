export interface EnvLine {
  name: string;
  value: string;
  line: number;
}

const assignment = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*(?:[=:]\s*(.*))?$/;

function unquote(text: string): string {
  const quoted = /^(['"])((?:\\.|(?!\1).)*)\1/s.exec(text);
  if (!quoted) return text.replace(/\s+#.*$/, '').trim();
  const [, mark, inner = ''] = quoted;
  if (mark === "'") return inner.replace(/\\'/g, "'");
  return inner.replace(/\\([nrt"\\$])/g, (_all, letter: string) => ({ n: '\n', r: '\r', t: '\t' })[letter] ?? letter);
}

export function readDotenv(text: string): EnvLine[] {
  return text.split('\n').flatMap((line, index) => {
    if (/^\s*(#|$)/.test(line)) return [];
    const [, name, value] = assignment.exec(line.replace(/\r$/, '')) ?? [];
    return name && value !== undefined ? [{ name, value: unquote(value), line: index }] : [];
  });
}

const plain = /^[A-Za-z0-9_./:@%+,=-]*$/;
export const quoteValue = (value: string) => {
  if (plain.test(value)) return value;
  if (!value.includes("'") && !value.includes('\n')) return `'${value}'`;
  return `"${value.replace(/[\\"$]/g, '\\$&').replace(/\n/g, '\\n')}"`;
};

export function setDotenv(text: string, name: string, value: string | undefined): string {
  const lines = text.split('\n');
  const found = readDotenv(text).findLast((one) => one.name === name);
  if (found) {
    const old = lines[found.line]!;
    const start = /^\s*(?:export\s+)?[A-Za-z_][A-Za-z0-9_.-]*\s*[=:]\s*/.exec(old)![0];
    const note =
      /^(['"])(?:\\.|(?!\1).)*\1(\s+#.*)$/.exec(old.slice(start.length))?.[2] ??
      /^[^'"]\S*(\s+#.*)$/.exec(old.slice(start.length))?.[1] ??
      '';
    if (value === undefined) lines.splice(found.line, 1);
    else lines[found.line] = `${start}${quoteValue(value)}${note}${old.endsWith('\r') ? '\r' : ''}`;
    return lines.join('\n');
  }
  if (value === undefined) return text;
  const head = text === '' || text.endsWith('\n') ? text : `${text}\n`;
  return `${head}${name}=${quoteValue(value)}\n`;
}
