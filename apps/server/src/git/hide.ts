export const HIDDEN = '••••••••';

const secretName =
  /(pass|password|passwd|passphrase|secret|token|salt|dsn|credentials?|(api|access|private|encryption|auth|signing|client|master|admin|secret)[_-]?key|_key|_pw)$|(^|_)(password|secret|private_?key)(_|$)|(database|db|redis|mongo|mongodb|amqp|smtp)_?(url|uri)$/i;
const plainValue = /^(|true|false|yes|no|on|off|null|~|\d{1,6}|\$\{?\w+\}?|\/[\w./-]*)$/i;
export const isSecretName = (name: string) => secretName.test(name) && !/_file$/i.test(name);

const pair = /^(\s*(?:-\s+)?(?:export\s+)?["']?)([A-Za-z_][\w.-]*)(["']?\s*(?::\s+|=\s*))(.*?)(["']?(?:\s+#.*)?\s*)$/;
const named = /^\s*(?:-\s+)?name:\s*["']?([\w.-]+)["']?\s*$/;
const indentOf = (text: string) => text.length - text.trimStart().length;
const login = /(:\/\/[^\s:/@]+:)([^\s@/]+)(@)/g;

const cover = (text: string, swap: (place: string, value: string) => string): string => {
  const documents = text.split(/^(?=---\s*$)/m);
  const seen = new Map<string, number>();
  const placed = (name: string, value: string) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return swap(`${name}#${count}`, value);
  };
  return documents
    .map((document) => {
      const isSecret =
        /^kind:\s*["']?(Sealed)?Secret["']?\s*$/m.test(document) && !/^kind:\s*["']?SealedSecret/m.test(document);
      let inData = -1;
      let block: { indent: number; name: string } | undefined;
      let before = '';
      return document
        .split('\n')
        .map((line) => {
          const indent = indentOf(line);
          if (block) {
            if (!line.trim() || indent > block.indent)
              return line.trim() ? line.slice(0, indent) + placed(block.name, line.trim()) : line;
            block = undefined;
          }
          if (inData >= 0 && line.trim() && indent <= inData) inData = -1;
          if (isSecret && /^\s*(data|stringData):\s*$/.test(line)) {
            inData = indent;
            return line;
          }
          const label = named.exec(line)?.[1];
          if (label) before = label;
          const [, start = '', key = '', middle = '', value = '', end = ''] = pair.exec(line) ?? [];
          const name = key === 'value' && before ? before : key;
          if (!key || !(inData >= 0 || isSecretName(name)) || key === 'name')
            return line.replace(
              login,
              (_all, head: string, secret: string, tail: string) => head + placed('login', secret) + tail,
            );
          if (/^[|>][+-]?\d*$/.test(value.trim())) {
            block = { indent, name };
            return line;
          }
          const quote = /^["']/.exec(value)?.[0] ?? '';
          const inner = quote ? value.slice(1) : value;
          if (inData < 0 && plainValue.test(inner)) return line;
          return start + key + middle + quote + placed(name, inner) + end;
        })
        .join('\n');
    })
    .join('');
};

export const hideSecrets = (text: string) => {
  const hidden = new Set<string>();
  const shown = cover(text, (place) => {
    hidden.add(place.replace(/#\d+$/, ''));
    return HIDDEN;
  });
  return { text: shown, hidden: [...hidden] };
};

export const restoreSecrets = (text: string, original: string): { text: string; lost: string[] } => {
  if (!text.includes(HIDDEN)) return { text, lost: [] };
  const values = new Map<string, string>();
  cover(original, (place, value) => {
    values.set(place, value);
    return value;
  });
  const lost: string[] = [];
  const restored = cover(text, (place, value) => {
    if (!value.includes(HIDDEN)) return value;
    const known = values.get(place);
    if (known === undefined) lost.push(place.replace(/#\d+$/, ''));
    return known ?? value;
  });
  return { text: restored, lost: restored.includes(HIDDEN) && !lost.length ? ['value'] : lost };
};
