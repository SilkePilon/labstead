const SIDE = 32;
const TINY = 32;
const SEEN = 40;
const DARK = 96;

export type Look = 'plain' | 'light' | 'full' | 'tiny' | 'tiny-light';
export const isFound = (name: string | null | undefined) => name?.startsWith('site-') === true;

export function judge(pixels: Uint8ClampedArray, side: number, tiny: boolean): Look {
  let seen = 0;
  let dark = 0;
  for (let at = 0; at < pixels.length; at += 4) {
    if (pixels[at + 3]! < SEEN) continue;
    seen++;
    if (Math.max(pixels[at]!, pixels[at + 1]!, pixels[at + 2]!) < DARK) dark++;
  }
  const last = side - 1;
  const corners = [0, last, last * side, last * side + last];
  const isFull = corners.every((corner) => pixels[corner * 4 + 3]! > 200);
  if (isFull) return tiny ? 'tiny' : 'full';
  const isDark = seen > 0 && dark / seen > 0.7 && seen < side * side * 0.86;
  if (tiny) return isDark ? 'tiny-light' : 'tiny';
  return isDark ? 'light' : 'plain';
}

export function lookOf(image: HTMLImageElement): Look {
  const { naturalWidth: width, naturalHeight: height } = image;
  const canvas = document.createElement('canvas');
  canvas.width = SIDE;
  canvas.height = SIDE;
  const paper = canvas.getContext('2d', { willReadFrequently: true });
  if (!paper || !width || !height) return 'plain';
  const scale = SIDE / Math.max(width, height);
  const [wide, high] = [width * scale, height * scale];
  paper.drawImage(image, (SIDE - wide) / 2, (SIDE - high) / 2, wide, high);
  return judge(paper.getImageData(0, 0, SIDE, SIDE).data, SIDE, Math.max(width, height) < TINY);
}
