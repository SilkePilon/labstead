import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { styleText } from 'node:util';
import { KitError } from '../error.ts';

export const line = (...parts: unknown[]) => console.log(parts.join(' '));
export const bad = (...parts: unknown[]) => console.log(styleText('red', parts.join(' ')));
export const look = (...parts: unknown[]) => console.log(styleText('yellow', parts.join(' ')));
export const good = (...parts: unknown[]) => console.log(styleText('green', parts.join(' ')));
export const quiet = (...parts: unknown[]) => console.log(styleText('dim', parts.join(' ')));
export const title = (...parts: unknown[]) => console.log(styleText('bold', parts.join(' ')));

export const kilobytes = (size: number) => `${(size / 1024).toFixed(1)} KB`.padStart(10);

export const tell = (error: unknown) => {
  if (error instanceof KitError) return error.fix ? `${error.message}. ${error.fix}` : error.message;
  if (!(error instanceof Error)) return String(error);
  const { code } = error as { code?: string };
  return `${code ? `${code}: ` : ''}${error.message}`;
};

export function pluginsFolder(from = process.cwd()): string {
  for (let at = from, next = resolve(at, '..'); ; at = next, next = resolve(at, '..')) {
    if (existsSync(join(at, 'pnpm-workspace.yaml')) && existsSync(join(at, 'plugins'))) return join(at, 'plugins');
    if (next === at) return from;
  }
}

export const pathOf = (name: string) =>
  /[/\\]|\.ya?ml$/.test(name) || (!existsSync(join(pluginsFolder(), name)) && existsSync(name))
    ? resolve(name)
    : join(pluginsFolder(), name);
