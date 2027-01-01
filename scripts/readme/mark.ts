import { hex, pass8, type Rgb, ramp, WHITE } from '../../apps/web/src/dither/engine.ts';
import { type Pixel, png } from './png.ts';

export const ground: Rgb = [10, 10, 10];
export const blue = hex('#a8c8ff');
const tones = ramp(blue);
const CORNER = 0.24;

export interface Shape {
  cells: number;
  core?: number;
  reach?: number;
}

const lightAt = ({ cells, core = 0.125, reach = 0.5 }: Shape) => {
  const middle = (cells - 1) / 2;
  const fold = (value: number) => Math.min(value, cells - 1 - value);
  return (x: number, y: number): Rgb | undefined => {
    const far = Math.hypot(x - middle, y - middle) / cells;
    if (far <= core) return WHITE;
    const level = Math.max(0, (reach - far) / (reach - core)) ** 1.5 * tones.length;
    const step = Math.floor(level) + (pass8(fold(x), fold(y), level % 1) ? 1 : 0);
    return step > 0 ? tones[Math.min(tones.length, step) - 1] : undefined;
  };
};

const SAMPLES = 4;
const coverage = (x: number, y: number, size: number) => {
  const radius = size * CORNER;
  const inside = (at: number) => Math.max(radius - at, at - (size - radius), 0);
  let hits = 0;
  for (let i = 0; i < SAMPLES ** 2; i++) {
    const a = x + ((i % SAMPLES) + 0.5) / SAMPLES;
    const b = y + (Math.floor(i / SAMPLES) + 0.5) / SAMPLES;
    if (Math.hypot(inside(a), inside(b)) <= radius) hits++;
  }
  return hits / SAMPLES ** 2;
};

export const markPng = (size: number, shape: Shape, tile: 'round' | 'square' | 'none' = 'round') => {
  const light = lightAt(shape);
  const cell = size / shape.cells;
  return png(size, (x, y): Pixel => {
    const color = light(Math.floor(x / cell), Math.floor(y / cell));
    if (tile === 'none') return color ? [255, 255, 255, Math.round(Math.max(...color))] : [0, 0, 0, 0];
    return [...(color ?? ground), tile === 'square' ? 255 : Math.round(coverage(x, y, size) * 255)];
  });
};

const code = (color: Rgb) => `#${color.map((value) => value.toString(16).padStart(2, '0')).join('')}`;

export const markSvg = (shape: Shape) => {
  const light = lightAt(shape);
  const rows = new Map<string, string>();
  for (let y = 0; y < shape.cells; y++) {
    for (let x = 0; x < shape.cells; x++) {
      const color = light(x, y);
      if (!color) continue;
      let wide = 1;
      while (light(x + wide, y)?.join() === color.join()) wide++;
      const key = code(color);
      rows.set(key, `${rows.get(key) ?? ''}M${x} ${y}h${wide}v1h-${wide}z`);
      x += wide - 1;
    }
  }
  const paths = [...rows].map(([color, path]) => `<path fill="${color}" d="${path}"/>`);
  const size = shape.cells;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" rx="${size * CORNER}" fill="${code(ground)}"/><g shape-rendering="crispEdges">${paths.join('')}</g></svg>\n`;
};
