import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { engine, folders, tryEngine } from './host.ts';

const exists = async (name: string) => (await tryEngine(['inspect', name])).code === 0;

export async function startPlainContainer(): Promise<void> {
  if (await exists('it-tools')) return;
  await engine([
    'run',
    '-d',
    '--name',
    'it-tools',
    '--restart',
    'unless-stopped',
    '-p',
    '8085:80',
    'corentinth/it-tools:latest',
  ]);
}

export async function stopFileBrowser(): Promise<void> {
  await engine(['stop', 'filebrowser']);
}

export async function loseNotesFile(): Promise<void> {
  await rm(join(folders.stacks, 'notes'), { recursive: true, force: true });
}

export async function leaveUnusedVolumes(): Promise<void> {
  if ((await tryEngine(['volume', 'inspect', 'old-photos-data'])).code === 0) return;
  await engine(['volume', 'create', 'old-photos-data']);
  await engine(['volume', 'create', 'wiki_database']);
  await engine([
    'run',
    '--rm',
    '-v',
    'old-photos-data:/photos',
    '-v',
    'wiki_database:/wiki',
    '--entrypoint',
    'sh',
    'redis:8.8.6-alpine',
    '-c',
    'dd if=/dev/urandom of=/photos/library.bin bs=1M count=180 2>/dev/null; dd if=/dev/urandom of=/wiki/data.bin bs=1M count=24 2>/dev/null',
  ]);
}

export const notesProjectRuns = () => exists('memos');
