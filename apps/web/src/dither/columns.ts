import { animate } from 'motion/react';
import { hex, mix, mount, type Paint, pass8, type Rgb, still, WHITE } from './engine';

export interface Column {
  used: number;
  extra: number;
  gone: number;
}
const RED = hex('#e05a65');
const ease = (t: number) => 1 - (1 - t) ** 3.4;

export function columns(host: HTMLElement, first: Rgb, start: Column[]) {
  let tone = first;
  let now = start.map((c) => ({ ...c }));
  let run: { stop: () => void } | null = null;

  const paint: Paint = (frame) => {
    const { width, height } = frame;
    const step = width / now.length;
    const light = mix(tone, WHITE, 0.8);
    now.forEach((c, i) => {
      const left = Math.round((i + 0.12) * step);
      const right = Math.round((i + 0.88) * step);
      const used = Math.round(height * c.used * (1 - c.gone));
      const extra = Math.round(height * c.extra);
      for (let up = 0; up < height; up++) {
        const y = height - 1 - up;
        for (let x = left; x < right; x++) {
          frame.dot(x, y, WHITE, 0.045);
          if (up < used) {
            if (up === used - 1) frame.dot(x, y, light);
            else if (pass8(x, y, 0.14 + 0.62 * (up / used))) frame.dot(x, y, tone, 0.85);
          } else if (up < used + extra) {
            if (up === used + extra - 1 || pass8(x, y, 0.55)) frame.dot(x, y, WHITE, 0.95);
          } else if (c.gone > 0 && pass8(x, y, c.gone * 0.7 * Math.max(0, 1 - up / (height * 0.62)) ** 1.5))
            frame.dot(x, y, RED, 0.9);
        }
      }
    });
  };
  const canvas = mount(host, () => paint, false);
  return {
    move(next: Column[]) {
      run?.stop();
      const from = now;
      if (still()) {
        now = next;
        return canvas.draw();
      }
      run = animate(0, 1, {
        duration: 0.6,
        ease: 'linear',
        onUpdate: (t) => {
          const e = ease(t);
          now = next.map((c, i) => ({
            used: from[i]!.used + (c.used - from[i]!.used) * e,
            extra: from[i]!.extra + (c.extra - from[i]!.extra) * e,
            gone: from[i]!.gone + (c.gone - from[i]!.gone) * e,
          }));
          canvas.draw();
        },
      });
    },
    tone(next: Rgb) {
      tone = next;
      canvas.draw();
    },
    stop() {
      run?.stop();
      canvas.stop();
    },
  };
}
