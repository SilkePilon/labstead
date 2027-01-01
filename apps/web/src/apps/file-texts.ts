import type { AppFile } from '@labstead/protocol';
import { useMemo } from 'react';
import { signal } from '../state/signal';

const texts = signal<{ of: Record<string, string> }>({ of: {} });
const keyOf = (app: string, path: string) => `${app}\n${path}`;
export const write = (app: string, { path, text }: AppFile, next: string) =>
  texts.set(({ of }) => {
    const { [keyOf(app, path)]: _, ...rest } = of;
    return { of: next === text ? rest : { ...rest, [keyOf(app, path)]: next } };
  });
export const forget = (app: string) =>
  texts.set(({ of }) => ({
    of: Object.fromEntries(Object.entries(of).filter(([key]) => !key.startsWith(`${app}\n`))),
  }));
export function useTexts(app: string, files: readonly AppFile[] | undefined) {
  const all = texts.use(({ of }) => of);
  return useMemo(
    () =>
      (files ?? []).map((file) => ({
        file,
        text: all[keyOf(app, file.path)] ?? file.text,
        changed: all[keyOf(app, file.path)] !== undefined,
      })),
    [all, app, files],
  );
}
export const nameOf = (path: string) => path.split('/').at(-1) ?? path;
