import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { KitError } from '../error.ts';

const codeNames = ['plugin.ts', 'plugin.js', 'plugin.mjs'];
const fileNames = ['plugin.yaml', 'plugin.yml'];
const logoTypes: Record<string, string> = { '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };

export interface Source {
  name: string;
  folder: string;
  main: string;
  type: 'code' | 'file';
  logo?: string;
  readme?: string;
  files: string[];
}

const isFileName = (path: string) => ['.yaml', '.yml'].includes(extname(path));

async function readLogo(folder: string, names: string[]) {
  const name = names.find((file) => /^logo\.(svg|png|webp)$/.test(file));
  if (!name) return undefined;
  const data = await readFile(join(folder, name));
  return { path: join(folder, name), uri: `data:${logoTypes[extname(name)]};base64,${data.toString('base64')}` };
}

export async function findSource(path: string): Promise<Source> {
  const at = await realpath(path).catch(() => {
    throw new KitError(`There is no plugin at ${path}`, 'Give the path of a folder with plugin.ts, or of a .yaml file');
  });
  const info = await stat(at);
  if (info.isFile()) {
    if (!isFileName(at))
      throw new KitError(`${basename(at)} is not a plugin`, 'A plugin without a folder is one .yaml file');
    return { name: basename(at, extname(at)), folder: dirname(at), main: at, type: 'file', files: [at] };
  }
  const names = await readdir(at);
  const code = codeNames.find((name) => names.includes(name));
  const file = fileNames.find((name) => names.includes(name));
  const main = code ?? file;
  if (!main) throw new KitError(`${basename(at)} has no plugin.ts`, 'Add plugin.ts or plugin.yaml to the folder');
  const logo = await readLogo(at, names);
  const readme = names.includes('README.md') ? join(at, 'README.md') : undefined;
  return {
    name: basename(at),
    folder: at,
    main: join(at, main),
    type: code ? 'code' : 'file',
    logo: logo?.uri,
    readme: readme && (await readFile(readme, 'utf8')),
    files: [join(at, main), logo?.path, readme].filter((name) => name !== undefined),
  };
}
