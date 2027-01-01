import { useMemo } from 'react';
import { Dither } from '../dither/charts';
import { hex, type Paint, pass8, ramp } from '../dither/engine';
import type { Placed } from '../state/boards';
import { useTint } from '../state/look';
import { pack } from './pack';

const COLS = 10;
export function PlanOf({ list, on = true }: { list: Placed[]; on?: boolean }) {
  const tint = useTint();
  const paint = useMemo<Paint>(() => {
    const { slots, rows } = pack(list, COLS);
    const tones = ramp(hex(tint));
    return (frame) => {
      const { width, height } = frame;
      const step = (width + 2) / COLS;
      const tall = (height + 2) / Math.max(4, rows);
      let i = 0;
      for (const [id, s] of slots) {
        const x0 = Math.round(s.x * step);
        const y0 = Math.round(s.y * tall);
        const x1 = Math.round((s.x + s.w) * step) - 2;
        const y1 = Math.round((s.y + s.h) * tall) - 2;
        const seed = (id.length * 7 + i++ * 13) % 17;
        const big = s.h > 1;
        for (let y = y0; y < y1; y++)
          for (let x = x0; x < x1; x++) {
            const edge = (x === x0 || x === x1 - 1) && (y === y0 || y === y1 - 1);
            if (edge) continue;
            frame.dot(x, y, [255, 255, 255], on ? 0.085 : 0.045);
            const u = (x - x0) / (x1 - x0);
            const v = (y1 - y) / (y1 - y0);
            const high = big
              ? 0.62 * Math.max(0, 1 - Math.hypot(u - 0.5, (v - 0.46) * 1.1) / 0.42)
              : 0.42 * (0.55 + 0.45 * Math.sin(u * 5 + seed)) - v;
            if (!on || (big ? high <= 0.02 : high < 0)) continue;
            if (pass8(x, y, big ? high * 1.5 : 0.75 - v * 0.7))
              frame.dot(x, y, tones[big ? (high > 0.4 ? 3 : 2) : 2]!, 0.95);
          }
      }
    };
  }, [list, tint, on]);
  return <Dither paint={paint} className="fill" />;
}
