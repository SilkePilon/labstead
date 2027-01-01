interface Cookie {
  name: string;
  value: string;
  path: string;
  secure: boolean;
  until: number;
}

const MOST = 50;

function readUntil(attributes: Map<string, string>): number {
  const age = attributes.get('max-age');
  if (age !== undefined) return Date.now() + Number(age) * 1000;
  const expires = attributes.get('expires');
  const at = expires === undefined ? Number.NaN : Date.parse(expires);
  return Number.isNaN(at) ? Number.POSITIVE_INFINITY : at;
}

function readCookie(text: string, url: URL): Cookie | undefined {
  const [pair = '', ...rest] = text.split(';');
  const mark = pair.indexOf('=');
  if (mark < 1) return undefined;
  const attributes = new Map(
    rest.map((part) => {
      const [key = '', ...value] = part.split('=');
      return [key.trim().toLowerCase(), value.join('=').trim()] as const;
    }),
  );
  const path = attributes.get('path');
  return {
    name: pair.slice(0, mark).trim(),
    value: pair.slice(mark + 1).trim(),
    path: path?.startsWith('/') ? path : url.pathname.replace(/\/[^/]*$/, '') || '/',
    secure: attributes.has('secure'),
    until: readUntil(attributes),
  };
}

const covers = (path: string, wanted: string) =>
  wanted === path || wanted.startsWith(path.endsWith('/') ? path : `${path}/`);

export class CookieJar {
  #cookies = new Map<string, Cookie>();

  keep(lines: string[], url: URL): void {
    for (const line of lines) {
      const cookie = readCookie(line, url);
      if (!cookie) continue;
      const key = `${cookie.path} ${cookie.name}`;
      this.#cookies.delete(key);
      if (cookie.until > Date.now() && this.#cookies.size < MOST) this.#cookies.set(key, cookie);
    }
  }

  header(url: URL): string | undefined {
    const now = Date.now();
    const fitting = [...this.#cookies.values()]
      .filter(
        ({ until, path, secure }) =>
          until > now && covers(path, url.pathname) && (!secure || url.protocol === 'https:'),
      )
      .sort((one, other) => other.path.length - one.path.length);
    return fitting.length > 0 ? fitting.map(({ name, value }) => `${name}=${value}`).join('; ') : undefined;
  }

  clear(): void {
    this.#cookies.clear();
  }
}
