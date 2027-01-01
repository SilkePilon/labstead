import { animate } from 'motion/react';
import { mix, mount, type Paint, pass8, type Rgb, ramp, still, WHITE } from './engine';
import { glow } from './trouble';

export interface Light {
  left: number;
  right: number;
  power: number;
}

const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3.2;
const part = (a: number, b: number, t: number) => a + (b - a) * t;

export function footlight(host: HTMLElement, first: Rgb, haze = 1, spill?: number) {
  let tones = ramp(first);
  let line = mix(first, WHITE, 0.8);
  let now: Light = { left: 0, right: 0, power: 0 };
  let run: { stop: () => void } | null = null;

  const paint: Paint = (frame) => {
    if (now.power < 0.02) return;
    const { width, height } = frame;
    const k = width / Math.max(1, host.clientWidth);
    const from = now.left * k;
    const to = now.right * k;
    const soft = spill ? spill * k : height * 0.75;
    const off = (x: number) => (x < from ? from - x : x > to ? x - to : 0);
    if (haze)
      glow(frame, tones, 0.72 * haze, (u, v) => now.power * Math.exp(-((off(u * width) / soft) ** 2)) * v ** 1.8);
    for (let x = Math.round(from); x < Math.round(to); x++)
      if (pass8(x, 0, now.power * 1.02)) frame.dot(x, height - 1, line);
  };
  const canvas = mount(host, () => paint, false);

  return {
    move(to: Light | null, snap = false) {
      run?.stop();
      const start = { ...now };
      const end = to ?? { ...now, power: 0 };
      if (snap || still()) {
        now = end;
        canvas.draw();
        return;
      }
      if (start.power < 0.02) {
        start.left = end.left;
        start.right = end.right;
      }
      const ahead = end.left + end.right > start.left + start.right;
      run = animate(0, 1, {
        duration: 0.36,
        ease: 'linear',
        onUpdate: (t) => {
          const lead = ease(t * 1.5);
          const tail = ease(t);
          now = {
            left: part(start.left, end.left, ahead ? tail : lead),
            right: part(start.right, end.right, ahead ? lead : tail),
            power: part(start.power, end.power, ease(t * 1.4)),
          };
          canvas.draw();
        },
      });
    },
    tone(next: Rgb) {
      tones = ramp(next);
      line = mix(next, WHITE, 0.8);
      canvas.draw();
    },
    stop() {
      run?.stop();
      canvas.stop();
    },
  };
}
