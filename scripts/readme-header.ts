import { readFile, writeFile } from 'node:fs/promises';
import { pass8, type Rgb, ramp } from '../apps/web/src/dither/engine.ts';
import { PRODUCT } from '../apps/web/src/name.ts';
import { openBrowser } from './lib/browser.ts';
import { inRoot } from './lib/paths.ts';
import { line, size } from './lib/print.ts';
import { film } from './readme/film.ts';
import { blue } from './readme/mark.ts';

const WIDE = 1200;
const TALL = 300;
const CELL = 5;
const SHARP = 1.6;
const FRAMES = 56;
const FRAME_MS = 107;
const columns = WIDE / CELL;
const rows = TALL / CELL;

const paper = (tone: Rgb): Rgb[] =>
  [0.1, 0.2, 0.34, 0.5, 0.66].map((part) => tone.map((value) => Math.round(255 - (255 - value) * part)) as never);
const looks = {
  dark: { text: '#f5f5f5', tones: ramp(blue) },
  light: { text: '#101114', tones: paper([45, 104, 222]) },
};

const ease = (from: number, to: number, value: number) => {
  const part = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return part * part * (3 - 2 * part);
};
const levelAt = (x: number, y: number, turn: number) => {
  const across = ((x + 0.5) / columns - 0.5) / 0.5;
  const down = ((y + 0.5) / rows - 0.5) / 0.66;
  const far = Math.hypot(across, down);
  const angle = Math.atan2(down, across);
  const light =
    0.5 +
    0.28 * Math.sin(3 * angle + turn) +
    0.22 * Math.sin(5 * angle - turn + 1.3) +
    0.12 * Math.sin(8 * angle + 2 * turn);
  return ease(0.36, 0.5, far) * ease(1.02, 0.5, far) ** 1.6 * (0.35 + 0.95 * light) * 3.6;
};
const cellsAt = (frame: number, tones: number) => {
  const cells: number[] = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const level = levelAt(x, y, (frame / FRAMES) * Math.PI * 2);
      cells.push(Math.min(tones, Math.floor(level) + (pass8(x, y, level % 1) ? 1 : 0)));
    }
  }
  return cells;
};

const font = await readFile(
  inRoot('apps/web/node_modules/@fontsource-variable/noto-sans/files/noto-sans-latin-wght-normal.woff2'),
  'base64',
);
const browser = await openBrowser();
try {
  const tab = await browser.newPage();
  await tab.evaluate(async (data) => {
    const face = new FontFace('Site', `url(data:font/woff2;base64,${data})`, { weight: '100 900' });
    document.fonts.add(await face.load());
  }, font);
  for (const [name, { text, tones }] of Object.entries(looks)) {
    const pictures: Buffer[] = [];
    let still = '';
    for (let frame = 0; frame < FRAMES; frame++) {
      const made = await tab.evaluate(
        ({ cells, colors, text, word, columns, cell, wide, tall, isFirst }) => {
          const canvas = document.createElement('canvas');
          canvas.width = wide;
          canvas.height = tall;
          const context = canvas.getContext('2d')!;
          cells.forEach((tone, index) => {
            if (!tone) return;
            context.fillStyle = colors[tone - 1]!;
            context.fillRect((index % columns) * cell, Math.floor(index / columns) * cell, cell, cell);
          });
          context.fillStyle = text;
          context.font = `600 ${tall * 0.307}px Site`;
          context.letterSpacing = `${tall * -0.0107}px`;
          context.textAlign = 'center';
          context.textBaseline = 'middle';
          context.fillText(word, wide / 2, tall / 2);
          const encode = (type: string) => canvas.toDataURL(type, 1).split(',')[1]!;
          return { film: encode('image/webp'), still: isFirst ? encode('image/png') : '' };
        },
        {
          ...{ cells: cellsAt(frame, tones.length), colors: tones.map((tone) => `rgb(${tone})`), text, word: PRODUCT },
          ...{ columns, cell: CELL * SHARP, wide: WIDE * SHARP, tall: TALL * SHARP, isFirst: frame === 0 },
        },
      );
      pictures.push(Buffer.from(made.film, 'base64'));
      still ||= made.still;
    }
    const files = {
      webp: film(pictures, WIDE * SHARP, TALL * SHARP, FRAME_MS),
      png: Buffer.from(still, 'base64'),
    };
    for (const [type, data] of Object.entries(files)) {
      const path = `.github/media/header-${name}.${type}`;
      await writeFile(inRoot(path), data);
      line(`${path}  ${size(data.length)}`);
    }
  }
} finally {
  await browser.close();
}
