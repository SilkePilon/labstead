import type { Picture } from './image.ts';
import type { Hint } from './page.ts';

export const SMALLEST = 16;
export const WORST = 9;
const LARGE = 512;

const rankSize = (width: number, height: number) => {
  const side = Math.min(width, height);
  const ratio = Math.max(width, height) / side;
  if (side < SMALLEST) return WORST;
  if (ratio > 1.7) return 7;
  if (side < 32) return 6;
  if (side < 48) return 5;
  if (side < 96 || ratio > 1.1) return 4;
  return Math.max(width, height) <= LARGE ? 1 : 2;
};
export function rankOf({ kind, width, height }: Picture, from: Hint['from']): number {
  if (from === 'social') return 8;
  if (kind === 'svg') return width / height > 1.7 || height / width > 1.7 ? 7 : from === 'mask' ? 3 : 0;
  return rankSize(width, height);
}

export function guessOf({ from, href, type = '', sizes = '' }: Hint): number {
  if (from === 'social') return 8;
  if (from === 'mask') return 3;
  const path = href.split(/[?#]/)[0]!.toLowerCase();
  if (/svg/i.test(type) || path.endsWith('.svg') || href.startsWith('data:image/svg')) return 0;
  const given = [...sizes.matchAll(/(\d+)x(\d+)/gi)].map(([, width, height]) =>
    rankSize(Number(width), Number(height)),
  );
  if (given.length) return Math.min(...given);
  if (from === 'touch') return 1;
  return path.endsWith('.ico') ? 4 : 2;
}
