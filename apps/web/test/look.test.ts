import { expect, it } from 'vitest';
import { isFound, judge } from '../src/ui/look';

const side = 32;
const draw = (paint: (x: number, y: number) => [number, number, number, number]) => {
  const pixels = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) pixels.set(paint(x, y), (y * side + x) * 4);
  return pixels;
};
const inside = (x: number, y: number) => Math.hypot(x - 15.5, y - 15.5) < 11;
const clear: [number, number, number, number] = [0, 0, 0, 0];

it('gives light ground only to dark pictures without a ground', () => {
  const ring = (color: [number, number, number, number]) => draw((x, y) => (inside(x, y) ? color : clear));
  expect(judge(ring([20, 20, 30, 255]), side, false)).toBe('light');
  expect(judge(ring([20, 20, 30, 255]), side, true)).toBe('tiny-light');
  expect(judge(ring([240, 200, 40, 255]), side, false)).toBe('plain');
  expect(
    judge(
      draw((x) => (x < 16 ? clear : [200, 30, 30, 255])),
      side,
      false,
    ),
  ).toBe('plain');
});
it('sees a picture with its own ground', () => {
  const tile = draw((x, y) => (inside(x, y) ? [255, 255, 255, 255] : [10, 10, 20, 255]));
  expect(judge(tile, side, false)).toBe('full');
  expect(judge(tile, side, true)).toBe('tiny');
});
it('knows the icons of websites by their name', () => {
  expect([isFound('site-0123456789abcdef'), isFound('jellyfin'), isFound(undefined)]).toEqual([true, false, false]);
});
