export type Tint = 'note' | 'key' | 'text' | 'value' | 'sign' | 'hidden';
export type Piece = [text: string, tint?: Tint];
export type Language = 'yaml' | 'env' | 'json' | 'plain';
export const HIDDEN = '••••••••';

export const languageOf = (path: string): Language => {
  const name = path.split('/').at(-1)!.toLowerCase();
  if (/\.(ya?ml)$/.test(name)) return 'yaml';
  if (/(^|\.)env(\.|$)|\.(conf|ini|toml|properties)$/.test(name)) return 'env';
  return name.endsWith('.json') ? 'json' : 'plain';
};
const constant = /^(true|false|yes|no|on|off|null|~|[-+]?\d[\d_.,:]*([a-z]{1,3})?)$/i;
function valuePieces(text: string): Piece[] {
  if (!text) return [];
  if (text.includes(HIDDEN)) return [[text, 'hidden']];
  const note = /^("[^"]*"|'[^']*'|[^\s#][^#]*?)?(\s+#.*)$/.exec(text);
  const body = note ? (note[1] ?? '') : text;
  const tint: Tint | undefined = constant.test(body.trim())
    ? 'value'
    : /^[|>][+-]?\d*$|^[&*!]/.test(body.trim())
      ? 'sign'
      : 'text';
  return [...(body ? [[body, tint] as Piece] : []), ...(note ? [[note[2]!, 'note'] as Piece] : [])];
}
function yaml(line: string): Piece[] {
  if (/^\s*#/.test(line) || /^---|^\.\.\.$/.test(line)) return [[line, 'note']];
  const found = /^(\s*(?:- +)*)((?:"[^"]*"|'[^']*'|[^\s:#"'[{][^:#]*?))(\s*:)(\s+|$)(.*)$/.exec(line);
  if (found) return [[found[1]!], [found[2]!, 'key'], [found[3]! + found[4]!, 'sign'], ...valuePieces(found[5]!)];
  const item = /^(\s*(?:- +)+|\s+)(.*)$/.exec(line);
  return item ? [[item[1]!, 'sign'], ...valuePieces(item[2]!)] : valuePieces(line);
}
function env(line: string): Piece[] {
  if (/^\s*[#;]/.test(line)) return [[line, 'note']];
  if (/^\s*\[/.test(line)) return [[line, 'key']];
  const found = /^(\s*(?:export\s+)?)([\w.-]+)(\s*=\s*)(.*)$/.exec(line);
  return found ? [[found[1]!], [found[2]!, 'key'], [found[3]!, 'sign'], ...valuePieces(found[4]!)] : [[line]];
}
const json = (line: string): Piece[] =>
  (line.match(/"(?:[^"\\]|\\.)*"\s*:|"(?:[^"\\]|\\.)*"|-?\d[\d.eE+-]*|true|false|null|[^"\dtfn-]+|./g) ?? []).map(
    (part) => [
      part,
      /:$/.test(part) ? 'key' : part[0] === '"' ? 'text' : /^(-?\d|true|false|null)/.test(part) ? 'value' : 'sign',
    ],
  );

const readers: Record<Language, (line: string) => Piece[]> = { yaml, env, json, plain: (line) => [[line]] };
export const pieces = (line: string, language: Language): Piece[] => readers[language](line).filter(([text]) => text);
