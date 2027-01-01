import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Config } from '../config.ts';
import type { Log, Logos } from '../core.ts';
import { type PictureKind, pictureKinds } from '../icons/image.ts';
import { messageOf, Problem } from '../problem.ts';
import { svgPolicy } from './site.ts';

const SOURCE = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons';
const WEEK = 7 * 86_400_000;
const RETRY = 10 * 60_000;
const LARGEST = 512 * 1024;
const LARGEST_LIST = 4 * 1024 * 1024;
const FOUND = /^site-[0-9a-f]{16}$/;
const listed = ['svg', 'png', 'webp'] as const;
type Kind = (typeof listed)[number];
const allKinds = Object.keys(pictureKinds) as PictureKind[];

const load = async (url: string, most: number) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: 'error' });
  if (!response.ok || !response.body) throw new Error(`The icon source answered ${response.status}`);
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.byteLength;
    if (size > most) throw new Error('The file is too large');
    parts.push(part);
  }
  return Buffer.concat(parts);
};
const genuine = (kind: Kind, bytes: Buffer) =>
  kind === 'svg'
    ? /<svg[\s>]/i.test(bytes.toString('utf8', 0, 4096))
    : kind === 'png'
      ? bytes.readUInt32BE(0) === 0x89504e47
      : bytes.toString('latin1', 8, 12) === 'WEBP';

const colorsIn = /(?:fill|stroke|stop-color)\s*[:=]\s*["']?\s*(#[0-9a-f]{3,8}|rgb\([^)]{0,80}\)|[a-z]+)/gi;
const darkness = (color: string) => {
  if (/^(none|transparent|inherit|url|var)$/i.test(color)) return null;
  if (/^(currentcolor|black|navy|midnightblue)$/i.test(color)) return true;
  const hex = /^#([0-9a-f]{3,8})$/i.exec(color)?.[1];
  const channels = hex
    ? (hex.length < 6
        ? [...hex.slice(0, 3)].map((c) => c + c)
        : [hex.slice(0, 2), hex.slice(2, 4), hex.slice(4, 6)]
      ).map((part) => Number.parseInt(part, 16))
    : color.startsWith('rgb')
      ? (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
      : null;
  if (channels?.length !== 3) return false;
  const [red, green, blue] = channels as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue < 48;
};
const LIGHT = '#e6e8ec';
export const lighten = (svg: string) =>
  svg
    .replace(colorsIn, (found, color: string) => (darkness(color) ? found.replace(color, LIGHT) : found))
    .replace(/<svg\b(?![^>]*\sfill=)/i, `<svg fill="${LIGHT}"`);
export const isDarkLogo = (svg: string) => {
  const found = [...svg.matchAll(colorsIn)].map(([, color]) => darkness(color!)).filter((one) => one !== null);
  return found.every(Boolean);
};

export const createLogos = (core: { config: Config; log(scope: string): Log }, source = SOURCE): Logos => {
  const { config } = core;
  const log = core.log('logos');
  const bundled = join(config.site, 'logos');
  const kept = join(config.data, 'logos');
  const busy = new Map<string, Promise<void>>();
  let known: Map<string, Kind> | null = null;
  let knownUntil = 0;
  let reading: Promise<Map<string, Kind>> | null = null;

  const have = new Set<string>();
  const note = async (folder: string) => {
    for (const file of await readdir(folder).catch(() => []))
      if (/^[a-z0-9].*\.(svg|png|webp)$/.test(file)) have.add(file.replace(/\.\w+$/, ''));
  };
  const read = async (folder: string, slug: string) => {
    for (const kind of FOUND.test(slug) ? allKinds : listed) {
      const bytes = await readFile(join(folder, `${slug}.${kind}`)).catch(() => null);
      if (bytes) return { kind, bytes };
    }
    return null;
  };
  const save = async (name: string, bytes: Uint8Array) => {
    await mkdir(kept, { recursive: true, mode: 0o700 });
    const path = join(kept, name);
    await writeFile(`${path}.part`, bytes);
    await rename(`${path}.part`, path);
  };
  const readNames = async () => {
    if (known && Date.now() < knownUntil) return known;
    const path = join(kept, '_list.json');
    const age =
      Date.now() -
      (await stat(path)
        .then((found) => found.mtimeMs)
        .catch(() => 0));
    let text = age < WEEK ? await readFile(path, 'utf8') : null;
    knownUntil = Date.now() + (text ? WEEK - age : WEEK);
    if (!text) {
      try {
        text = (await load(`${source}/tree.json`, LARGEST_LIST)).toString('utf8');
        await save('_list.json', Buffer.from(text));
      } catch (error) {
        log.debug('The list of icons could not be read', { error });
        knownUntil = Date.now() + RETRY;
        text = await readFile(path, 'utf8').catch(() => '{}');
      }
    }
    const tree = JSON.parse(text) as Partial<Record<Kind, string[]>>;
    known = new Map(
      (['webp', 'png', 'svg'] as const).flatMap((kind) =>
        (tree[kind] ?? []).map((name) => [name.replace(/\.\w+$/, ''), kind] as const),
      ),
    );
    return known;
  };
  const names = () => {
    reading ??= readNames().finally(() => {
      reading = null;
    });
    return reading;
  };
  const download = async (slug: string) => {
    const kind = (await names()).get(slug);
    if (!kind) return;
    const bytes = await load(`${source}/${kind}/${slug}.${kind}`, LARGEST);
    if (!genuine(kind, bytes)) throw new Error('The file is not an image');
    await save(`${slug}.${kind}`, bytes);
  };
  const answer = ({ kind, bytes }: { kind: PictureKind; bytes: Buffer<ArrayBuffer> }) =>
    new Response(bytes, {
      headers: {
        'content-type': pictureKinds[kind],
        'cache-control': 'public, max-age=604800',
        'content-security-policy': svgPolicy,
      },
    });

  const find = async (name: string, signedIn: () => Promise<boolean>) => {
    if (FOUND.test(name)) return (await signedIn()) ? read(kept, name) : null;
    const own = (await read(bundled, name)) ?? (await read(kept, name));
    if (own || !config.logos || config.offline || !(await signedIn())) return own;
    const now = busy.get(name) ?? download(name).finally(() => busy.delete(name));
    busy.set(name, now);
    await now.catch((error) => log.debug('A logo could not be loaded', { logo: name, error: messageOf(error) }));
    return read(kept, name);
  };

  const answerFor = async (slug: string, signedIn: () => Promise<boolean>): Promise<Response> => {
    const name = slug.replace(/\.(svg|png|webp)$/, '').toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{0,80}$/.test(name)) throw new Problem(404, 'logo', 'This logo does not exist');
    const isPlain = !/-(light|dark)$/.test(name);
    const clear = isPlain && !FOUND.test(name) ? await read(bundled, `${name}-light`) : null;
    if (clear) return answer(clear);
    const found = await find(name, signedIn);
    if (!found) throw new Problem(404, 'logo', 'This logo does not exist');
    const svg = found.kind === 'svg' ? found.bytes.toString('utf8') : '';
    if (!svg || !isPlain || !isDarkLogo(svg)) return answer(found);
    const light = FOUND.test(name) ? null : await find(`${name}-light`, signedIn);
    return answer(light ?? { kind: 'svg', bytes: Buffer.from(lighten(svg)) });
  };

  return {
    async ready() {
      await Promise.all([note(bundled), note(kept), config.logos && !config.offline && names()]);
    },
    knows: (name) => have.has(name) || (config.logos && !config.offline && known?.has(name) === true),
    keep: (name, kind, bytes) => save(`${name}.${kind}`, bytes),
    async forget(name) {
      if (FOUND.test(name)) for (const kind of allKinds) await rm(join(kept, `${name}.${kind}`), { force: true });
    },
    answer: answerFor,
  };
};
