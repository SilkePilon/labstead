import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { Missing } from '../lib/paths.ts';

const shells = join(homedir(), '.cache/ms-playwright');

export const findChromium = (): string | undefined => {
  if (process.env.CHROMIUM) return process.env.CHROMIUM;
  const folders = existsSync(shells) ? readdirSync(shells) : [];
  const newest = folders
    .filter((name) => name.startsWith('chromium_headless_shell-'))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    .map((name) => join(shells, name, 'chrome-headless-shell-linux64/chrome-headless-shell'))
    .find(existsSync);
  if (newest) return newest;
  if (existsSync(chromium.executablePath())) return undefined;
  throw new Missing('There is no browser. Run "pnpm exec playwright install --only-shell chromium"');
};
