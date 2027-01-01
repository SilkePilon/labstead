import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { withLock } from './lock.ts';
import { cacheDir, stateFile } from './paths.ts';

export type Section = Record<string, any>;
export type LabState = Record<string, Section>;

export async function readState(): Promise<LabState> {
  try {
    return JSON.parse(await readFile(stateFile, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
}

let queue: Promise<void> = Promise.resolve();

async function write(change: (state: LabState) => void): Promise<void> {
  await mkdir(cacheDir, { recursive: true });
  await withLock('state', 60, async () => {
    const state = await readState();
    change(state);
    await writeFile(`${stateFile}.new`, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
    await rename(`${stateFile}.new`, stateFile);
  });
}

export function updateState(change: (state: LabState) => void): Promise<void> {
  const result = queue.then(() => write(change));
  queue = result.catch(() => {});
  return result;
}

export const newSecret = (bytes = 12) => randomBytes(bytes).toString('hex');
