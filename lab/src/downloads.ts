import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { access, mkdir, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { cacheDir } from './paths.ts';

export const downloadsDir = join(cacheDir, 'downloads');

async function sha256(path: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex');
}

export async function download(url: string, name: string, checksum?: string): Promise<string> {
  const path = join(downloadsDir, name);
  try {
    await access(path);
    return path;
  } catch {
    await mkdir(downloadsDir, { recursive: true });
  }
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Cannot download ${url}: ${response.status}`);
  const partial = `${path}.part`;
  await pipeline(Readable.fromWeb(response.body as any), createWriteStream(partial));
  if (checksum && (await sha256(partial)) !== checksum) throw new Error(`The checksum of ${name} is wrong`);
  await rename(partial, path);
  return path;
}
