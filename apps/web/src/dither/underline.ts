import { animate } from 'motion/react';
import { mix, mount, type Paint, type Rgb, still, WHITE } from './engine';

const GAP = 3;
export function underline(host: HTMLElement, first: Rgb) {
  let line = mix(first, WHITE, 0.8);
  let part = 0;
  let from = 0.5;
  let run: { stop: () => void } | null = null;
  const paint: Paint = (frame) => {
    const { width, height } = frame;
    const mid = from * width;
    const reach = Math.max(mid, width - mid) * part;
    const start = Math.floor(((width - 1) % GAP) / 2);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        if (part > 0 && Math.abs(x + 0.5 - mid) <= reach) frame.dot(x, y, line);
        else if (x >= start && (x - start) % GAP === 0) frame.dot(x, y, WHITE, 0.72);
      }
  };
  const canvas = mount(host, () => paint, false);
  return {
    turn(on: boolean, spot = 0.5) {
      run?.stop();
      if (on) from = spot;
      const goal = on ? 1 : 0;
      if (still()) {
        part = goal;
        canvas.draw();
        return;
      }
      run = animate(part, goal, {
        duration: 0.32,
        ease: [0.22, 1, 0.36, 1],
        onUpdate: (value) => {
          part = value;
          canvas.draw();
        },
      });
    },
    tone(next: Rgb) {
      line = mix(next, WHITE, 0.8);
      canvas.draw();
    },
    stop() {
      run?.stop();
      canvas.stop();
    },
  };
}
