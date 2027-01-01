import { animate } from 'motion/react';
import { type Frame, mount, type Paint, type Rgb, shade, still } from './engine';

export interface Lit {
  tones: Rgb[];
  at: (u: number, v: number, tick: number) => number;
  kept?: Map<string, Uint8ClampedArray>;
}
export interface Spot {
  u: number;
  v: number;
}

export function drawFlip(frame: Frame, look: Lit, part: number, on: boolean, from: Spot, tick: number) {
  if (part <= 0) return;
  const { width, height } = frame;
  const ox = from.u * width;
  const oy = from.v * height;
  const far = Math.max(
    Math.hypot(ox, oy),
    Math.hypot(width - ox, oy),
    Math.hypot(ox, height - oy),
    Math.hypot(width - ox, height - oy),
  );
  const edge = Math.max(8, far * 0.62);
  const front = part * (far + edge);
  const moving = part < 1;
  const spark = (on ? 0.4 : 0.18) * Math.min(1, (1 - part) * 2.4) * Math.min(1, part * 5);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let light = look.at((x + 0.5) / width, (y + 0.5) / height, tick);
      if (moving) {
        const near = (front - Math.hypot(x + 0.5 - ox, y + 0.5 - oy)) / edge;
        if (near <= 0) continue;
        const k = Math.min(1, near);
        light =
          light * k * k * (3 - 2 * k) +
          spark * (near < 0.45 ? Math.exp(-(((near - 0.45) / 0.3) ** 2)) : Math.exp((0.45 - near) / 1.1));
      }
      if (light > 0) shade(frame, look.tones, x, y, light);
    }
}

export function flip(host: HTMLElement, first: Lit, on: boolean, zoom = 1) {
  let look = first;
  let part = on ? 1 : 0;
  let goal = on;
  let from: Spot = { u: 0.5, v: 0.5 };
  let run: { stop: () => void } | null = null;
  const paint: Paint = (frame, tick) => {
    if (part < 1 || !look.kept) return drawFlip(frame, look, part, goal, from, tick);
    const size = `${frame.width}x${frame.height}`;
    const old = look.kept.get(size);
    if (old) return frame.data.set(old);
    drawFlip(frame, look, part, goal, from, tick);
    look.kept.set(size, frame.data.slice());
  };
  const canvas = mount(host, () => paint, !first.kept, 2, zoom);
  return {
    turn(next: boolean, spot: Spot) {
      if (next === goal && !run) return;
      run?.stop();
      goal = next;
      from = spot;
      if (still()) {
        part = next ? 1 : 0;
        canvas.draw();
        return;
      }
      const size = Math.hypot(host.clientWidth, host.clientHeight);
      run = animate(part, next ? 1 : 0, {
        duration: Math.min(0.72, 0.36 + size * 0.0016) * (next ? 1 : 0.86),
        ease: next ? [0.25, 0.6, 0.3, 1] : [0.3, 0.22, 0.55, 1],
        onUpdate: (value) => {
          part = value;
          canvas.draw();
        },
        onComplete: () => {
          run = null;
        },
      });
    },
    look(next: Lit) {
      if (next === look) return;
      look = next;
      canvas.draw();
    },
    stop() {
      run?.stop();
      canvas.stop();
    },
  };
}
