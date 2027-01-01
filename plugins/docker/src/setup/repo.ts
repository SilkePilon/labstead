import { publicRepo } from '@labstead/sdk';
import { compose } from '../apps/labels.ts';
import type { Unit } from '../apps/unit.ts';
import { toText } from '../engine/bytes.ts';
import type { AnyLab } from '../engine/types.ts';
import { parentOf, withFolders } from '../host/files.ts';

export interface Repo {
  repo: string;
  repoPath: string;
}

const HOUR = 3_600_000;
const known = new Map<string, { at: number; repo: Repo | undefined }>();

export function readRemote(config: string): string | undefined {
  const url =
    /\[remote "origin"\][^[]*?\burl\s*=\s*(\S+)/.exec(config)?.[1] ??
    /\[remote [^\]]*\][^[]*?\burl\s*=\s*(\S+)/.exec(config)?.[1];
  return url && publicRepo(url);
}

async function search(lab: AnyLab, file: string): Promise<Repo | undefined> {
  const folders: string[] = [];
  for (let folder = parentOf(file); folder !== '/'; folder = parentOf(folder)) folders.push(folder);
  const top = folders.at(-1);
  if (!top) return undefined;
  return withFolders(lab, [{ from: top }], async (archive) => {
    for (const folder of folders) {
      const config = await archive.read(`${folder}/.git/config`).catch(() => undefined);
      const repo = config && readRemote(toText(config));
      if (repo) return { repo, repoPath: file.slice(folder.length + 1) };
      if (config) return undefined;
    }
    return undefined;
  });
}

export async function findRepo(lab: AnyLab, unit: Unit): Promise<Repo | undefined> {
  const file = unit.labels[compose.files]?.split(',')[0];
  if (!file?.startsWith('/')) return undefined;
  const found = known.get(file);
  if (found && Date.now() - found.at < HOUR) return found.repo;
  const repo = await search(lab, file).catch(() => undefined);
  known.set(file, { at: Date.now(), repo });
  return repo;
}
