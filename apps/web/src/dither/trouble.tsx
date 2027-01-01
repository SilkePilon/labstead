import { useEffect, useRef, useState } from 'react';
import { useTint } from '../state/look';
import { Dither } from './charts';
import { type Frame, hex, mint, type Paint, pass8, type Rgb, ramp, red, still } from './engine';

export type Trouble = 'down' | 'busy' | undefined;

const LEAVE = 1300;

export function glow(frame: Frame, tones: Rgb[], peak: number, strength: (u: number, v: number) => number) {
  const { width, height } = frame;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const s = strength((x + 0.5) / width, (y + 0.5) / height);
      if (s <= 0) continue;
      const level = s * s * (1.6 - 0.6 * s) * peak * tones.length;
      const shade = Math.floor(level) + (pass8(x, y, level % 1) ? 1 : 0);
      const tone = tones[Math.min(tones.length, shade) - 1];
      if (tone) frame.dot(x, y, tone);
    }
}

export function TroubleDither({ state }: { state: Trouble }) {
  const tint = useTint();
  const before = useRef(state);
  const left = useRef(0);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const was = before.current;
    before.current = state;
    if (state || !was || still()) return;
    left.current = performance.now();
    setLeaving(true);
    const id = setTimeout(() => setLeaving(false), LEAVE);
    return () => clearTimeout(id);
  }, [state]);

  if (!state && !leaving) return null;
  const paint: Paint = (frame, tick) => {
    if (state === 'down') {
      const breath = 0.06 * Math.sin(tick * 0.2);
      glow(frame, red, 0.86, (_, v) => v * 0.98 + breath);
    } else if (state === 'busy') glow(frame, ramp(hex(tint)), 0.6, (_, v) => 0.22 + 0.62 * ((v + tick * 0.05) % 1));
    else {
      const gone = (performance.now() - left.current) / LEAVE;
      glow(frame, mint, 0.8, (_, v) => v - gone * 1.05);
    }
  };
  return <Dither paint={paint} live className="fill trouble" />;
}

export function TroubleEdge() {
  const paint: Paint = (frame, tick) => {
    const reach = 36 / frame.width;
    glow(frame, red, 0.8, (u) => 0.94 - u / reach + 0.05 * Math.sin(tick * 0.2));
  };
  return <Dither paint={paint} live className="fill" />;
}
