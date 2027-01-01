import { realpath } from 'node:fs/promises';
import { checkPlugin, type Problem } from '@labstead/sdk/check';
import type { BuiltFolder } from '../build/index.ts';
import { checkFolder } from './folder.ts';
import { checkLink, linksOf } from './links.ts';
import { knownLogos } from './logos.ts';

export type { Problem };

const logos = Promise.withResolvers<Set<string> | undefined>();
let asked = false;
const readLogos = () => {
  if (!asked) void knownLogos().then(logos.resolve, () => logos.resolve(undefined));
  asked = true;
  return logos.promise;
};

async function checkLogo({ logo, plugin }: BuiltFolder): Promise<Problem[]> {
  if (plugin.logo === undefined || logo !== undefined) return [];
  const known = await readLogos();
  if (!known)
    return [{ level: 'warn', where: 'logo', text: 'The list of logos cannot be loaded, so the name is not checked' }];
  if (known.has(plugin.logo)) return [];
  const near = [...known].filter((name) => name.includes(plugin.logo!) || plugin.logo!.includes(name)).slice(0, 5);
  const fix = near.length > 0 ? `Use one of ${near.join(', ')}` : 'Add logo.svg to the folder, or use icon';
  return [{ level: 'error', where: 'logo', text: `There is no logo "${plugin.logo}"`, fix }];
}

export async function checkBuilt(
  built: BuiltFolder,
  path: string,
  options: { links?: boolean } = {},
): Promise<Problem[]> {
  const links = options.links ? linksOf(built.plugin) : [];
  const parts = await Promise.all([
    checkPlugin(built.plugin),
    checkLogo(built),
    checkFolder(built, await realpath(path)),
    ...links.map(([where, url]) => checkLink(where, url)),
  ]);
  return parts.flat();
}
