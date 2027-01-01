import { hex, type Rgb, toHex } from '../../dither/engine';

const SATURATION = 0.85;
const LIGHTNESS = 0.6;
export const rgbOf = (hue: number): Rgb => {
  const reach = SATURATION * Math.min(LIGHTNESS, 1 - LIGHTNESS);
  const part = (n: number) => {
    const k = (n + hue * 12) % 12;
    return (LIGHTNESS - reach * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
  };
  return [part(0), part(8), part(4)];
};
export const colorOf = (hue: number) => toHex(rgbOf(hue)).toLowerCase();
export const hueOf = (color: string) => {
  const [r, g, b] = hex(color);
  const high = Math.max(r, g, b);
  const wide = high - Math.min(r, g, b);
  if (!wide) return 0;
  const turn = high === r ? ((g - b) / wide + 6) % 6 : high === g ? (b - r) / wide + 2 : (r - g) / wide + 4;
  return turn / 6;
};
