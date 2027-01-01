import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const LIST = 'https://raw.githubusercontent.com/homarr-labs/dashboard-icons/main/tree.json';
const bundled = new URL('../../../../apps/web/public/logos/', import.meta.url);
const DAY = 86_400_000;

const folder = () => join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'labstead');
const bare = (file: string) => file.replace(/\.\w+$/, '');

async function download(path: string): Promise<string[]> {
  const answer = await fetch(LIST, { signal: AbortSignal.timeout(15_000) });
  if (!answer.ok) throw new Error(`The list of logos answers ${answer.status}`);
  const tree = (await answer.json()) as Record<string, string[]>;
  const names = [...new Set(Object.values(tree).flat().map(bare))].sort();
  await mkdir(folder(), { recursive: true });
  await writeFile(path, JSON.stringify(names));
  return names;
}

export async function knownLogos(): Promise<Set<string> | undefined> {
  const own = (await readdir(bundled).catch(() => [])).map(bare);
  const path = join(folder(), 'logos.json');
  const cached = async () => JSON.parse(await readFile(path, 'utf8')) as string[];
  const fresh = await stat(path).then(
    ({ mtimeMs }) => Date.now() - mtimeMs < 7 * DAY,
    () => false,
  );
  const names = await (fresh ? cached() : download(path).catch(cached)).catch(() => undefined);
  return names && new Set([...own, ...names]);
}
