import { LAND, setLand } from './planet';
import land from './world-land.png';

let ready = false;
const waiting = new Set<() => void>();
const image = new Image();
image.onload = () => {
  const canvas = document.createElement('canvas');
  canvas.width = LAND.wide;
  canvas.height = LAND.high;
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  c.drawImage(image, 0, 0);
  const { data } = c.getImageData(0, 0, LAND.wide, LAND.high);
  setLand(new Uint8Array(LAND.wide * LAND.high).map((_, i) => (data[i * 4]! > 127 ? 1 : 0)));
  ready = true;
  for (const run of waiting) run();
};
image.src = land.src;

export const onLand = (run: () => void) => {
  waiting.add(run);
  if (ready) run();
  return () => void waiting.delete(run);
};
