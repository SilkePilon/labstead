import type { Change } from '@labstead/sdk';

const HIDDEN = '••••••••';
export const hideIn = (files: Change[], hidden: string[]): Change[] => {
  const texts = [...new Set(hidden.flatMap((text) => [text, Buffer.from(text).toString('base64')]))].sort(
    (one, two) => two.length - one.length,
  );
  return files.map((file) => ({
    ...file,
    after: texts.reduce((after, text) => after.replaceAll(text, HIDDEN), file.after),
  }));
};
