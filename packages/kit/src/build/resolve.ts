import { realpath } from 'node:fs/promises';
import { isBuiltin } from 'node:module';
import { relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { OnResolveArgs, OnResolveResult, Plugin } from 'esbuild';

const OWN = /^@labstead\/(sdk|kit)(\/|$)/;
const PASSED = Symbol('resolved');

export const inside = (folder: string, path: string) => {
  const way = relative(folder, path);
  return way !== '..' && !way.startsWith(`..${sep}`) && !way.startsWith(sep);
};

const refuse = (text: string): OnResolveResult => ({ errors: [{ text }] });

export interface Borders {
  root: string;
  packages: boolean;
}

export const closedImports = ({ root, packages }: Borders): Plugin => ({
  name: 'closed-imports',
  setup(build) {
    build.onResolve({ filter: OWN }, ({ path }) => ({
      path: fileURLToPath(import.meta.resolve(path)),
      sideEffects: false,
    }));
    build.onResolve({ filter: /.*/ }, async (asked: OnResolveArgs): Promise<OnResolveResult | undefined> => {
      if (asked.kind === 'entry-point' || asked.pluginData === PASSED) return undefined;
      if (isBuiltin(asked.path)) {
        return refuse(`A plugin runs in a sealed box without ${asked.path}. Everything it can use is in lab`);
      }
      const { resolveDir, kind, importer } = asked;
      const found = await build.resolve(asked.path, { resolveDir, kind, importer, pluginData: PASSED });
      if (found.errors.length > 0 || found.external) return found;
      const fromPlugin = inside(root, importer) || importer === '<stdin>';
      if (!fromPlugin || inside(root, await realpath(found.path))) return found;
      const isPackage = !asked.path.startsWith('.') && !asked.path.startsWith('/');
      if (isPackage && packages) return found;
      return refuse(`${asked.path} is outside the folder of the plugin`);
    });
  },
});
