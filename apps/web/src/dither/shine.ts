import { mount, onBeat, type Paint, pass8, type Rgb, still } from './engine';

export interface Look {
  tones: Rgb[];
  peak: number;
  at: (u: number, v: number, tick: number, width: number, height: number) => number;
  live?: boolean;
}
export type Order = (u: number, v: number, width: number, height: number) => number;

const TIME = 1200;
const SOFT = 0.45;
const rise = (s: number) => (s <= 0 ? 0 : s * s * (1.6 - 0.6 * s));

export function shine(host: HTMLElement, first: Look | null, order: Order) {
  let now = first;
  let before: Look | null = null;
  let began = -Infinity;
  let frame = 0;
  let off: (() => void) | null = null;

  const paint: Paint = (image, tick) => {
    const { width, height } = image;
    const t = Math.min(1, (performance.now() - began) / TIME);
    const front = (1 - (1 - t) ** 1.9) * (1 + SOFT * 1.5);
    const crest = (now ?? before)?.tones;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const u = (x + 0.5) / width;
        const v = (y + 0.5) / height;
        let look = now;
        let lift = 0;
        if (t < 1) {
          const place = order(u, v, width, height);
          const far = front - place;
          if (far < SOFT && !pass8(x + 3, y + 6, Math.max(0, far / SOFT))) look = before;
          lift = 2.1 * (1 - t) * (1 - 0.6 * place) * Math.exp(-(((far - 0.24) / 0.17) ** 2));
        }
        const level = (look ? rise(look.at(u, v, tick, width, height)) * look.peak * look.tones.length : 0) + lift;
        const tones = lift > 0.35 ? crest : look?.tones;
        if (level <= 0 || !tones) continue;
        const step = Math.floor(level) + (pass8(x, y, level % 1) ? 1 : 0);
        if (step) image.dot(x, y, tones[Math.min(tones.length, step) - 1]!);
      }
  };
  const canvas = mount(host, () => paint, false);
  const rest = () => {
    off?.();
    off = now?.live ? onBeat(canvas.draw) : null;
  };
  const loop = () => {
    canvas.draw();
    if (performance.now() - began < TIME) {
      frame = requestAnimationFrame(loop);
      return;
    }
    frame = 0;
    before = null;
    canvas.draw();
    rest();
  };
  rest();
  return {
    turn(next: Look | null) {
      if (next === now) return;
      before = now;
      now = next;
      off?.();
      off = null;
      if (still()) {
        before = null;
        canvas.draw();
        rest();
        return;
      }
      began = performance.now();
      if (!frame) frame = requestAnimationFrame(loop);
    },
    stop() {
      cancelAnimationFrame(frame);
      off?.();
      canvas.stop();
    },
  };
}
