import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import type { Boot } from '@labstead/protocol';
import { Problem } from '../problem.ts';
import { product } from '../product.ts';
import { accepts, squeeze } from './squeeze.ts';
import { pathIn, type Visit } from './visit.ts';

export const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.wasm': 'application/wasm',
};
interface Page {
  before: string;
  after: string;
  policy: string;
  changed: number;
}
const slot = /<script[^>]*\bid="boot"[^>]*>[\s\S]*?<\/script>/;
const scripts = /<script\b([^>]*)>([\s\S]*?)<\/script>/g;
const runs = (attributes: string) =>
  !/\bsrc=/.test(attributes) && !/\btype="(?!module|text\/javascript)/.test(attributes);

export const policyFor = (hashes: string[]) =>
  [
    "default-src 'self'",
    `script-src 'self'${hashes.map((hash) => ` '${hash}'`).join('')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
export const safeJson = (value: unknown) =>
  JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/g,
    (sign) => `\\u${sign.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );

const readPage = (text: string, base: string, changed: number): Page => {
  const html = base ? text.replaceAll('/_next/', `${base}/_next/`) : text;
  const hashes = [...html.matchAll(scripts)]
    .filter(([, attributes = '', body]) => body && runs(attributes))
    .map(([, , body = '']) => `sha256-${createHash('sha256').update(body).digest('base64')}`);
  const found = slot.exec(html);
  const at = found ? found.index : Math.max(0, html.indexOf('</head>'));
  return {
    before: html.slice(0, at),
    after: html.slice(at + (found?.[0].length ?? 0)),
    policy: policyFor([...new Set(hashes)]),
    changed,
  };
};

export const createSite = (folder: string, boot: (request: Request) => Promise<Boot>) => {
  const pages = new Map<string, Page>();
  const info = (path: string) =>
    stat(path)
      .then((found) => (found.isFile() ? found : null))
      .catch(() => null);

  const page = async (request: Request, path: string, base: string, changed: number) => {
    let known = pages.get(base);
    if (known?.changed !== changed) {
      known = readPage(await readFile(path, 'utf8'), base, changed);
      if (pages.size > 8) pages.clear();
      pages.set(base, known);
    }
    const headers = new Headers({
      'content-type': types['.html']!,
      'cache-control': 'no-store',
      'content-security-policy': known.policy,
    });
    const body = `${known.before}<script id="boot" type="application/json">${safeJson(await boot(request))}</script>${known.after}`;
    return new Response(await squeeze(request, body, headers), { headers });
  };
  const file = async (request: Request, path: string, name: string, size: number, changed: number) => {
    const type = types[extname(path).toLowerCase()] ?? 'application/octet-stream';
    const tag = `"${size.toString(36)}-${Math.round(changed).toString(36)}"`;
    const headers = new Headers({
      'content-type': type,
      'cache-control': name.startsWith('/_next/static/')
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=0, must-revalidate',
      etag: `W/${tag}`,
    });
    if (type === 'image/svg+xml') headers.set('content-security-policy', svgPolicy);
    if (request.headers.get('if-none-match')?.includes(tag)) return new Response(null, { status: 304, headers });
    for (const [kind, end] of [
      ['br', '.br'],
      ['gzip', '.gz'],
    ] as const) {
      if (!accepts(request, kind) || !(await info(path + end))) continue;
      headers.set('content-encoding', kind);
      headers.set('vary', 'Accept-Encoding');
      return new Response(await readFile(path + end), { headers });
    }
    return new Response(await squeeze(request, await readFile(path), headers), { headers });
  };

  return async (request: Request, visit: Visit): Promise<Response> => {
    let name: string;
    try {
      name = normalize(decodeURIComponent(pathIn(request, visit))).replaceAll(sep, '/');
    } catch {
      throw new Problem(400, 'path', 'This address is not valid');
    }
    if (name.includes('\0') || name.split('/').some((part) => part.startsWith('.')))
      throw new Problem(404, 'path', 'This address does not exist');
    const path = join(folder, name);
    const exact = name.endsWith('/') ? null : await info(path);
    if (exact && extname(name) !== '.html') return file(request, path, name, exact.size, exact.mtimeMs);
    if (extname(name) && !exact) throw new Problem(404, 'path', 'This file does not exist');
    const start = join(folder, 'index.html');
    const found = await info(start);
    if (!found) throw new Problem(503, 'site', `The site is not built yet. ${product.name} looks for it in ${folder}`);
    return page(request, start, visit.base, found.mtimeMs);
  };
};
export const svgPolicy = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
