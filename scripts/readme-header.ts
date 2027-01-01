import { readFile, writeFile } from 'node:fs/promises';
import { pass8, type Rgb, ramp } from '../apps/web/src/dither/engine.ts';
import { PRODUCT } from '../apps/web/src/name.ts';
import { openBrowser } from './lib/browser.ts';
import { inRoot } from './lib/paths.ts';
import { line, size } from './lib/print.ts';
import { blue, markSvg } from './readme/mark.ts';

const WIDE = 1200;
const TALL = 300;
const CELL = 4;
const MARK = 88;
const columns = WIDE / CELL;
const rows = TALL / CELL;
const center = { x: 0.5, y: 0.5, wide: 0.46, tall: 0.62 };

const paper = (tone: Rgb): Rgb[] =>
  [0.1, 0.2, 0.34, 0.5, 0.66].map((part) => tone.map((value) => Math.round(255 - (255 - value) * part)) as never);
const looks = {
  dark: { text: '#f5f5f5', tones: ramp(blue), peak: 0.62 },
  light: { text: '#101114', tones: paper([45, 104, 222]), peak: 0.62 },
};

const glow = (tones: Rgb[], peak: number) => {
  let dots = '';
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const far = Math.hypot((x / columns - center.x) / center.wide, (y / rows - center.y) / center.tall);
      const near = Math.max(0, 1 - far);
      const level = near * near * (1.6 - 0.6 * near) * peak * tones.length;
      const step = Math.floor(level) + (pass8(x, y, level % 1) ? 1 : 0);
      if (step > 0)
        dots += `<rect x="${x}" y="${y}" width="1" height="1" fill="rgb(${tones[Math.min(tones.length, step) - 1]})"/>`;
    }
  }
  return `<svg class="glow" viewBox="0 0 ${columns} ${rows}" shape-rendering="crispEdges">${dots}</svg>`;
};

const font = await readFile(
  inRoot('apps/web/node_modules/@fontsource-variable/noto-sans/files/noto-sans-latin-wght-normal.woff2'),
  'base64',
);
const page = ({ text, tones, peak }: (typeof looks)['dark']) => `<!doctype html><style>
@font-face { font-family: Site; font-weight: 100 900; src: url(data:font/woff2;base64,${font}); }
body { margin: 0; width: ${WIDE}px; height: ${TALL}px; display: grid; place-items: center; position: relative; }
.glow { position: absolute; inset: 0; width: 100%; height: 100%; }
.name { position: relative; display: flex; align-items: center; gap: 26px; font: 600 76px/1 Site; letter-spacing: -0.035em; color: ${text}; }
.name svg { width: ${MARK}px; height: ${MARK}px; }
</style>${glow(tones, peak)}<div class="name">${markSvg({ cells: 32 })}<span>${PRODUCT}</span></div>`;

const browser = await openBrowser();
try {
  const tab = await browser.newPage({ viewport: { width: WIDE, height: TALL }, deviceScaleFactor: 2 });
  for (const [name, look] of Object.entries(looks)) {
    await tab.setContent(page(look));
    await tab.evaluate(() => document.fonts.ready.then(() => undefined));
    const path = `.github/media/header-${name}.png`;
    const data = await tab.screenshot({ omitBackground: true });
    await writeFile(inRoot(path), data);
    line(`${path}  ${size(data.length)}`);
  }
} finally {
  await browser.close();
}
