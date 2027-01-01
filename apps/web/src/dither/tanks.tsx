import { useEffect, useState } from 'react';
import { Dither, useTone } from './charts';
import { type Frame, hex, mix, type Paint, pass8, type Rgb, still, WHITE } from './engine';

export interface Tank {
  key: string;
  level?: number;
  state: 'ok' | 'busy' | 'bad' | 'off';
}
export type Shape = 'box' | 'can';

const RED = hex('#e05a65');
const RISE = 700;
const LID = 0.13;
const FLOW = 0.5;
const LOW = 3;

export function useRise(): number {
  const [grown, setGrown] = useState(() => (still() ? 1 : 0));
  useEffect(() => {
    if (still()) return setGrown(1);
    const begun = performance.now();
    let next = requestAnimationFrame(function step(now) {
      const t = Math.min(1, (now - begun) / RISE);
      setGrown(1 - (1 - t) ** 3);
      if (t < 1) next = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(next);
  }, []);
  return grown;
}

interface Place {
  from: number;
  to: number;
  high: number;
}
function draw(frame: Frame, { from, to, high }: Place, one: Tank, shape: Shape, tone: Rgb, lit: boolean, tick: number) {
  const wide = to - from;
  const color = one.state === 'bad' ? RED : tone;
  const cap = mix(color, WHITE, lit ? 0.75 : 0.45);
  const lid = shape === 'can' ? Math.max(2, Math.round(high * LID)) : 0;
  const level = one.state === 'bad' ? 1 : one.state === 'off' ? 0 : one.level;
  const full = high - 2 * lid;
  const filled = Math.round(full * Math.max(0, Math.min(1, level ?? 1)));
  const surface = lid + full - (level ? Math.max(LOW, filled) : filled);
  for (let x = 0; x < wide; x++) {
    const side = (x + 0.5 - wide / 2) / (wide / 2);
    const curve = lid * Math.sqrt(Math.max(0, 1 - side * side));
    const first = Math.round(lid - curve);
    const last = Math.round(high - 1 - lid + curve);
    const top = Math.round(surface + curve);
    const corner = shape === 'box' && (x === 0 || x === wide - 1);
    for (let y = first; y <= last; y++) {
      if (corner && (y === 0 || y === high - 1)) continue;
      const depth = (y - top) / Math.max(1, high);
      frame.dot(from + x, y, WHITE, lit ? 0.14 : 0.07);
      if (pass8(from + x, y, 0.14)) frame.dot(from + x, y, color, lit ? 0.6 : 0.34);
      if (shape === 'can' && y <= lid + curve) {
        if (y === first || y === Math.round(lid + curve)) frame.dot(from + x, y, color, 0.55);
        continue;
      }
      if (level === undefined) {
        if (pass8(from + x, y, lit ? 0.34 : 0.2)) frame.dot(from + x, y, color, 0.5);
        continue;
      }
      if (y < top || level <= 0) continue;
      if (y === top && level < 1) {
        frame.dot(from + x, y, cap);
        continue;
      }
      const wave = one.state === 'busy' ? 0.3 * Math.sin((x + y - tick * FLOW * 2) * 0.35) : 0;
      if (pass8(from + x, y, 0.9 - depth * 0.6 + wave)) frame.dot(from + x, y, color, lit ? 0.95 : 0.72 - depth * 0.35);
    }
  }
}

export function Tanks({
  tanks,
  shape,
  wide,
  gap,
  hover,
  grown,
}: {
  tanks: readonly Tank[];
  shape: Shape;
  wide: number;
  gap: number;
  hover: string | null;
  grown: number;
}) {
  const tone = useTone();
  const paint: Paint = (frame, tick) => {
    const scale = frame.width / (tanks.length * (wide + gap) - gap);
    tanks.forEach((one, i) => {
      const from = Math.round(i * (wide + gap) * scale);
      const to = Math.round((i * (wide + gap) + wide) * scale);
      const own = Math.max(0, Math.min(1, grown * (1 + tanks.length * 0.06) - i * 0.06));
      const level = one.level === undefined ? undefined : one.level * own;
      draw(frame, { from, to, high: frame.height }, { ...one, level }, shape, tone, hover === one.key, tick);
    });
  };
  return <Dither paint={paint} live={tanks.some(({ state }) => state === 'busy')} className="tanks-plot" />;
}
