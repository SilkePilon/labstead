interface Complaint {
  text: string;
  service?: string;
  word?: string;
}
type Rule = [pattern: RegExp, read: (found: string[]) => Complaint];

const types: Record<string, string> = {
  array: 'a list',
  object: 'a group of keys',
  string: 'text',
  integer: 'a whole number',
  number: 'a number',
  boolean: 'true or false',
};
const unknown = (word: string, service?: string): Complaint => ({
  text: `Unknown key “${word}”${service ? ` in ${service}` : ''}`,
  word,
  ...(service ? { service } : {}),
});

const rules: Rule[] = [
  [/services\.([\w-]+)\.(?:[\w.-]+\.)?([\w-]+) false schema/, ([service, word]) => unknown(word!, service)],
  [
    /(?:services\.([\w-]+)\S* )?additional properties '([^']+)' not allowed/i,
    ([service, word]) => unknown(word!, service),
  ],
  [
    /services\.([\w-]+)\.([\w.-]+) must be an? (\w+)/,
    ([service, word, type]) => ({
      text: `“${word}” in ${service} must be ${types[type!] ?? type}`,
      service: service!,
      word: word!.split('.').at(-1)!,
    }),
  ],
  [
    /services\[([\w-]+)\]\.([\w.-]+)' invalid (\w+): '([^']*)'/,
    ([service, word, what, value]) => ({
      text: `“${word}” in ${service} has an invalid ${what}: ${value}`,
      service: service!,
      word: word!.split('.').at(-1)!,
    }),
  ],
  [
    /service "([^"]+)" depends on undefined service "([^"]+)"/,
    ([service, word]) => ({
      text: `${service} depends on ${word}, which is not in the file`,
      service: service!,
      word: word!,
    }),
  ],
  [
    /service "([^"]+)" refers to undefined (\w+) ([^\s:]+)/,
    ([service, what, word]) => ({
      text: `${service} uses the ${what} ${word}, which is not in the file`,
      service: service!,
      word: word!,
    }),
  ],
  [/invalid (?:hostPort|containerPort|proto): (\S+)/, ([word]) => ({ text: `“${word}” is not a port`, word: word! })],
  [
    /service "([^"]+)" has neither an image nor a build context/,
    ([service]) => ({ text: `${service} has no image`, service: service! }),
  ],
];

const isWord = (line: string, word: string) =>
  new RegExp(`(^|[^\\w-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w-])`).test(line);

function lineOf(file: string, { service, word }: Complaint): number | undefined {
  const lines = file.split('\n');
  const from = service ? lines.findIndex((line) => new RegExp(`^\\s+["']?${service}["']?:`).test(line)) : 0;
  if (from < 0) return undefined;
  const at = word ? lines.findIndex((line, index) => index >= from && isWord(line, word)) : from;
  return at < 0 ? undefined : at + 1;
}

export function readComplaint(message: string, file: string): { text: string; line?: number } {
  for (const [pattern, read] of rules) {
    const found = pattern.exec(message);
    if (!found) continue;
    const complaint = read(found.slice(1));
    const line = lineOf(file, complaint);
    return { text: complaint.text, ...(line ? { line } : {}) };
  }
  const line = Number(/(?:at |, |yaml: )?line (\d+)/i.exec(message)?.[1] ?? /:(\d+):\d+/.exec(message)?.[1]);
  const text = message.replace(/^(validating )?\S+\.ya?ml: /, '').replace(/: invalid compose project$/, '');
  return { text, ...(line > 0 ? { line } : {}) };
}
