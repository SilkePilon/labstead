import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const folder = fileURLToPath(new URL('../../../../docs/plugins/', import.meta.url));

export interface Example {
  page: string;
  line: number;
  language: string;
  marks: string[];
  text: string;
}
export interface PageText {
  name: string;
  text: string;
  examples: Example[];
}

const fence = /^([ \t]*)```([^\n]*)\n([\s\S]*?)^\1```[ \t]*$/gm;

function examplesOf(page: string, text: string): Example[] {
  return [...text.matchAll(fence)].map((found) => {
    const [, indent = '', info = '', body = ''] = found;
    const [language = '', ...marks] = info.trim().split(/\s+/);
    const line = text.slice(0, found.index).split('\n').length;
    return { page, line, language, marks, text: body.replaceAll(new RegExp(`^${indent}`, 'gm'), '') };
  });
}

export async function readPages(): Promise<PageText[]> {
  const names = (await readdir(folder)).filter((name) => name.endsWith('.md')).sort();
  return Promise.all(
    names.map(async (name) => {
      const text = await readFile(folder + name, 'utf8');
      return { name, text, examples: examplesOf(name, text) };
    }),
  );
}
export const placeOf = ({ page, line }: Example) => `${page}:${line}`;
export const withoutCode = (text: string) => text.replaceAll(fence, '').replaceAll(/`[^`\n]*`/g, '');

export const anchorsOf = (text: string) => {
  const seen = new Map<string, number>();
  return new Set(
    [...text.replaceAll(fence, '').matchAll(/^#{1,6} (.+)$/gm)].map(([, title = '']) => {
      const plain = title.replaceAll('`', '').trim().toLowerCase();
      const anchor = plain.replaceAll(/[^\p{L}\p{N} _-]/gu, '').replaceAll(' ', '-');
      const count = seen.get(anchor) ?? 0;
      seen.set(anchor, count + 1);
      return count === 0 ? anchor : `${anchor}-${count}`;
    }),
  );
};
