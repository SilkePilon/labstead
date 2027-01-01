import { createHash } from 'node:crypto';
import defaults from './defaults.json' with { type: 'json' };
import type { Get, Tunnel } from './get.ts';
import { type Picture, readPicture } from './image.ts';
import { type Hint, readManifest, readPage } from './page.ts';
import { guessOf, rankOf, WORST } from './rank.ts';

const KB = 1024;
const MOST_PAGE = 512 * KB;
const MOST_ICON = 256 * KB;
const MOST_LOADS = 8;
const GOOD = 3;
const usual = ['favicon.svg', 'apple-touch-icon.png', 'favicon.ico', 'favicon.png'];
const pageTypes = 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5';
const iconTypes = 'image/svg+xml,image/png,image/*;q=0.9,*/*;q=0.5';
const fromGuard = /^\/(cdn-cgi|outpost\.goauthentik\.io|oauth2|\.within\.website)\//;

export const sumOf = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const isDefault = new Set(Object.values(defaults).flat());

export interface Icon extends Picture {
  source: string;
  sum: string;
}
export interface Seen {
  icon: Icon | null;
  names: string[];
}
export interface Search {
  get: Get;
  own(url: URL): boolean;
  refused(sum: string): boolean;
  signal: AbortSignal;
  tunnel?: Tunnel | undefined;
}
export interface Spotted {
  url: URL;
  folder: URL;
}

const readData = (href: string): Buffer | null => {
  const [, how = '', data = ''] = /^data:([^,]*),([\s\S]*)$/i.exec(href) ?? [];
  if (!data || data.length > MOST_ICON * 2) return null;
  try {
    return how.endsWith(';base64') ? Buffer.from(data, 'base64') : Buffer.from(decodeURIComponent(data));
  } catch {
    return null;
  }
};

export async function loadIcon(href: URL, { get, own, signal, tunnel }: Omit<Search, 'refused'>): Promise<Icon | null> {
  const isData = href.protocol === 'data:';
  if (!isData && (!/^https?:$/.test(href.protocol) || !own(href) || fromGuard.test(href.pathname))) return null;
  const got = isData ? null : await get(href, { most: MOST_ICON, accept: iconTypes, signal, own, tunnel });
  const raw = isData ? readData(href.href) : got?.status === 200 ? got.body : null;
  if (!raw?.length || isDefault.has(sumOf(raw))) return null;
  const picture = readPicture(raw);
  return picture && { ...picture, source: isData ? 'page' : got!.url.href, sum: sumOf(picture.bytes) };
}

async function pickBest(
  hints: { hint: Hint; url: URL }[],
  search: Search,
  before: Ranked | null,
): Promise<Ranked | null> {
  const order = hints.map((one) => ({ ...one, guess: guessOf(one.hint) })).sort((a, b) => a.guess - b.guess);
  const tried = new Set<string>();
  let best = before;
  for (const { hint, url, guess } of order) {
    if ((best && best.rank <= guess) || tried.size >= MOST_LOADS || search.signal.aborted) break;
    if (tried.has(url.href)) continue;
    tried.add(url.href);
    const icon = await loadIcon(url, search);
    if (!icon || search.refused(icon.sum)) continue;
    const rank = rankOf(icon, hint.from);
    if (rank < WORST && (!best || rank < best.rank || (rank === best.rank && icon.width > best.icon.width)))
      best = { icon, rank };
  }
  return best;
}
interface Ranked {
  icon: Icon;
  rank: number;
}

const placed = (hints: Hint[], base: URL) =>
  hints.flatMap((hint) => (URL.canParse(hint.href, base) ? [{ hint, url: new URL(hint.href, base) }] : []));
const textOf = (body: Buffer) => body.toString('utf8');

export async function searchPage({ url: start, folder }: Spotted, search: Search): Promise<Seen | null> {
  const { get, own, signal, tunnel } = search;
  const visit = (url: URL) => get(url, { most: MOST_PAGE, accept: pageTypes, cut: true, signal, own, tunnel });
  let got = await visit(start);
  if (!got || got.status >= 500) return null;
  const isPage = () =>
    got!.status < 400 && /<(html|head|link|meta|title|!doctype)\b/i.test(textOf(got!.body.subarray(0, 64 * KB)));
  let page = isPage() ? readPage(textOf(got.body)) : null;
  if (page?.leads && URL.canParse(page.leads, got.url)) {
    const next = new URL(page.leads, got.url);
    if (!own(next)) return null;
    got = await visit(next);
    if (!got || got.status >= 500) return null;
    page = isPage() ? readPage(textOf(got.body)) : null;
  }
  const names: string[] = [];
  let best: Ranked | null = null;
  if (page) {
    const base = page.base && URL.canParse(page.base, got.url) ? new URL(page.base, got.url) : got.url;
    const hints = placed(
      page.hints.filter(({ from }) => from !== 'social'),
      base,
    );
    if (page.manifest && URL.canParse(page.manifest, base)) {
      const at = new URL(page.manifest, base);
      const file = own(at)
        ? await get(at, { most: MOST_ICON, accept: 'application/manifest+json,*/*;q=0.5', signal, own, tunnel })
        : null;
      const manifest = file?.status === 200 ? readManifest(textOf(file.body)) : { hints: [], names: [] };
      hints.push(...placed(manifest.hints, file?.url ?? at));
      names.push(...manifest.names);
    }
    names.push(...page.names);
    best = await pickBest(hints, search, null);
  }
  if (!best || best.rank > GOOD) {
    best = await pickBest(
      placed(
        usual.map((href) => ({ from: 'usual', href })),
        folder,
      ),
      search,
      best,
    );
  }
  if (!best && page)
    best = await pickBest(
      placed(
        page.hints.filter(({ from }) => from === 'social'),
        got.url,
      ),
      search,
      null,
    );
  if (!best && !page) return null;
  return { icon: best?.icon ?? null, names };
}
