import { z } from 'zod';
import type { Size } from './boards.ts';
import { call } from './call.ts';

export const setupSteps = [
  'account',
  'platform',
  'discovery',
  'plugins',
  'credentials',
  'updates',
  'assistant',
  'pages',
] as const;
export type SetupStep = (typeof setupSteps)[number];

export interface ImportPreview {
  apps: { name: string; logo?: string; address?: string; app?: string }[];
  links: { name: string; logo?: string; address: string }[];
  connections: { plugin: string; name: string; state: 'ready' | 'refused' | 'known' | 'missing'; fault?: string }[];
  checks: { name: string; target: string; every: number | null }[];
  pages: { name: string; widgets: number }[];
  rules: { app: string; how: 'auto' | 'manual' | 'off' }[];
  skipped: string[];
  known: number;
}
export interface ImportResult {
  done: string[];
  failed: string[];
}

const source = z.object({
  id: z.string().max(80),
  files: z.record(z.string().max(300), z.string().max(20_000_000)).optional(),
});
export const setup = {
  'setup.finish': call(
    'owner',
    'Ends the setup and makes the chosen pages',
  )(z.object({ pages: z.array(z.string()).max(20).nullable() })),
  'setup.pages': call<{ id: string; name: string; icon: string; widgets: number; sizes: Size[] }[]>(
    'owner',
    'Lists the pages that can be made from what is connected',
  )(z.object({})),
  'imports.preview': call<ImportPreview>(
    'owner',
    'Shows what would come over from another dashboard or monitor',
  )(source),
  'imports.apply': call<ImportResult>(
    'owner',
    'Takes over links, connections, checks and pages from another tool',
  )(source),
};
