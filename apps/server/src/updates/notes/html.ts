const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  rsquo: '’',
  ndash: '-',
  mdash: '-',
};
export const decode = (text: string) =>
  text.replace(/&(#x?[0-9a-f]+|\w+);/gi, (whole, name: string) => {
    if (!name.startsWith('#')) return entities[name.toLowerCase()] ?? whole;
    const code = /^#x/i.test(name) ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
    return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
  });

const without = (html: string, name: string) => {
  const lower = html.toLowerCase();
  const end = `</${name}>`;
  const parts: string[] = [];
  let from = 0;
  for (;;) {
    const start = lower.indexOf(`<${name}`, from);
    const stop = start < 0 ? -1 : lower.indexOf(end, start);
    if (stop < 0) break;
    parts.push(html.slice(from, start));
    from = stop + end.length;
  }
  return parts.join('') + html.slice(from);
};
const mainOf = (html: string) => {
  const lower = html.toLowerCase();
  for (const name of ['article', 'main']) {
    const start = lower.indexOf(`<${name}`);
    const stop = start < 0 ? -1 : lower.lastIndexOf(`</${name}>`);
    if (stop > start) return html.slice(html.indexOf('>', start) + 1, stop);
  }
  return html;
};
const largest = 1_000_000;
const inner = '([\\s\\S]{0,400}?)';
const pair = (name: string) => new RegExp(`<(?:${name})(?:\\s[^>]{0,800})?>${inner}</(?:${name})>`, 'gi');

export const htmlToMarkdown = (html: string) => {
  let text = mainOf(html.slice(0, largest));
  for (const name of ['script', 'style', 'svg', 'nav', 'footer', 'head', 'noscript', 'pre']) text = without(text, name);
  for (const level of [1, 2, 3, 4, 5, 6])
    text = text.replace(
      pair(`h${level}`),
      (_, title: string) => `\n\n${'#'.repeat(level)} ${title.replace(/\s+/g, ' ')}\n\n`,
    );
  const plain = text
    .replace(pair('code'), '`$1`')
    .replace(pair('strong|b'), '**$1**')
    .replace(/<a\s[^>]{0,400}?href="(https?:[^"]{1,600})"[^>]{0,400}>([\s\S]{0,400}?)<\/a>/gi, '[$2]($1)')
    .replace(pair('summary'), '\n- **$1** ')
    .replace(/<li(?:\s[^>]{0,800})?>\s{0,40}(?:<p>)?/gi, '\n- ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|ul|ol|table|tr|details)>/gi, '\n\n')
    .replace(/<[^<>]{0,4000}>/g, '');
  return decode(plain)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};
