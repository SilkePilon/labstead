export type From = 'icon' | 'touch' | 'mask' | 'manifest' | 'usual' | 'social';
export interface Hint {
  from: From;
  href: string;
  type?: string;
  sizes?: string;
}
export interface Page {
  base?: string;
  hints: Hint[];
  manifest?: string;
  names: string[];
  leads?: string;
}

const MOST_TAGS = 400;
const LONGEST_NAME = 200;
const skipped = ['script', 'style', 'svg', 'template'];
const wanted = new Set(['link', 'meta', 'base', 'title']);

const signs: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (text: string) =>
  text.replace(
    /&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi,
    (all, ten?: string, hex?: string, name?: string) => {
      if (name) return signs[name.toLowerCase()] ?? all;
      const code = ten ? Number(ten) : Number.parseInt(hex!, 16);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
    },
  );

function readAttributes(text: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const [, name = '', two, one, bare] of text.matchAll(
    /([^\s"'=<>/]{1,40})\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g,
  ))
    found[name.toLowerCase()] ??= decode(two ?? one ?? bare ?? '').trim();
  return found;
}

function endOfTag(html: string, from: number): number {
  let quote = '';
  for (let at = from; at < html.length; at++) {
    const sign = html[at]!;
    if (quote) {
      if (sign === quote) quote = '';
    } else if (sign === '"' || sign === "'") quote = sign;
    else if (sign === '>') return at;
  }
  return -1;
}

function* tagsOf(html: string): Generator<{ name: string; attributes: Record<string, string>; end: number }> {
  const low = html.toLowerCase();
  const after = (text: string, from: number) => {
    const at = low.indexOf(text, from);
    return at < 0 ? html.length : at + text.length;
  };
  let count = 0;
  let at = low.indexOf('<');
  while (at >= 0 && count < MOST_TAGS) {
    if (low.startsWith('<!--', at)) {
      at = low.indexOf('<', after('-->', at + 4));
      continue;
    }
    const name = /^[a-z]{1,10}/.exec(low.slice(at + 1, at + 11))?.[0] ?? '';
    if (skipped.includes(name)) {
      at = low.indexOf('<', after(`</${name}`, at));
      continue;
    }
    if (wanted.has(name)) {
      const end = endOfTag(html, at);
      if (end < 0) return;
      count++;
      yield { name, attributes: readAttributes(html.slice(at + 1 + name.length, end)), end };
      at = low.indexOf('<', end);
      continue;
    }
    at = low.indexOf('<', at + 1);
  }
}

const nameTags = new Set(['application-name', 'apple-mobile-web-app-title', 'og:site_name']);

export function readPage(html: string): Page {
  const page: Page = { hints: [], names: [] };
  const social: Hint[] = [];
  let title = '';
  for (const { name, attributes, end } of tagsOf(html)) {
    const { href, content = '' } = attributes;
    if (name === 'base') page.base ??= href;
    else if (name === 'title') title ||= decode(html.slice(end + 1, html.indexOf('<', end + 1) >>> 0));
    else if (name === 'link' && href) {
      const rel = new Set((attributes.rel ?? '').toLowerCase().split(/\s+/));
      const { type, sizes } = attributes;
      const hint = { href, ...(type ? { type } : {}), ...(sizes ? { sizes } : {}) };
      if (rel.has('manifest')) page.manifest ??= href;
      else if (rel.has('icon')) page.hints.push({ from: 'icon', ...hint });
      else if (rel.has('apple-touch-icon') || rel.has('apple-touch-icon-precomposed'))
        page.hints.push({ from: 'touch', ...hint });
      else if (rel.has('mask-icon')) page.hints.push({ from: 'mask', ...hint });
    } else if (name === 'meta') {
      const key = (attributes.name ?? attributes.property ?? '').toLowerCase();
      if (nameTags.has(key)) page.names.push(content);
      else if (key === 'og:image' && content) social.push({ from: 'social', href: content });
      else if (attributes['http-equiv']?.toLowerCase() === 'refresh')
        page.leads ??= /^\s*[0-5](?:\.\d+)?\s*[;,]\s*url\s*=\s*["']?([^"']+)/i.exec(content)?.[1]?.trim();
    }
  }
  page.hints.push(...social);
  page.names.push(title);
  page.names = page.names
    .map((one) => one.replace(/\s+/g, ' ').trim())
    .filter((one) => one && one.length <= LONGEST_NAME);
  return page;
}

const textOf = (value: unknown) => (typeof value === 'string' ? value : undefined);
export function readManifest(text: string): { hints: Hint[]; names: string[] } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { hints: [], names: [] };
  }
  const { icons, name, short_name } = (value ?? {}) as Record<string, unknown>;
  const hints = (Array.isArray(icons) ? icons.slice(0, 60) : []).flatMap(
    (icon: Record<string, unknown> | null): Hint[] => {
      const href = textOf(icon?.src);
      const purpose = (textOf(icon?.purpose) ?? 'any').toLowerCase().split(/\s+/);
      if (!href || purpose.every((one) => one === 'monochrome')) return [];
      const type = textOf(icon?.type);
      const sizes = textOf(icon?.sizes);
      return [{ from: 'manifest', href, ...(type ? { type } : {}), ...(sizes ? { sizes } : {}) }];
    },
  );
  return { hints, names: [name, short_name].flatMap((one) => textOf(one)?.trim().slice(0, LONGEST_NAME) || []) };
}
