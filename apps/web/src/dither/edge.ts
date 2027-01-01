import { BAYER8, hex } from './engine';

const WIDE = 30;
const SLIM = 7;
const TALL = 8;
const CELL = 2;
const tones = { error: '#e05a65', warn: '#e5a95e' };

const draw = (tone: string, wide: number) => {
  const canvas = document.createElement('canvas');
  canvas.width = (wide + 2) * CELL;
  canvas.height = TALL * CELL;
  const pen = canvas.getContext('2d')!;
  const [r, g, b] = hex(tone);
  for (let y = 0; y < TALL; y++)
    for (let x = 0; x < wide; x++) {
      const strength = 0.92 * (1 - x / wide) ** 1.7;
      if (strength <= BAYER8[(y & 7) * 8 + (x & 7)]!) continue;
      pen.fillStyle = `rgb(${r} ${g} ${b} / ${0.3 + strength * 0.6})`;
      pen.fillRect((x + 1) * CELL, y * CELL, CELL, CELL);
    }
  return canvas.toDataURL();
};

let ready = false;
export function installEdges() {
  if (ready) return;
  ready = true;
  const { style } = document.documentElement;
  for (const [name, tone] of Object.entries(tones)) {
    style.setProperty(`--edge-${name}`, `url(${draw(tone, WIDE)})`);
    style.setProperty(`--slim-${name}`, `url(${draw(tone, SLIM)})`);
  }
}
