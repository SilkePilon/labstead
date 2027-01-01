import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export const prefix = 'labstead';
export const labDir = resolve(import.meta.dirname, '..');
export const cacheDir = process.env.LAB_CACHE ?? join(homedir(), '.cache', prefix);
export const stateFile = join(cacheDir, 'lab.json');
export const named = (name: string) => `${prefix}-${name}`;
