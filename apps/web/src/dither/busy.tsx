import { useEffect, useMemo, useState } from 'react';
import { Dither, useTone } from './charts';
import { mint, type Paint, ramp, still } from './engine';
import { glow } from './trouble';

export function Talk({ seed }: { seed: number }) {
  const tone = useTone();
  const tones = useMemo(() => ramp(tone), [tone]);
  const paint: Paint = (frame, tick) =>
    glow(
      frame,
      tones,
      0.62,
      (_, v) => v * 0.9 + 0.09 * Math.sin(tick * 0.45 + seed * 2.1) + 0.05 * Math.sin(tick * 1.1 + seed),
    );
  return <Dither paint={paint} live className="fill" />;
}

export function Working({ seed = 0 }: { seed?: number }) {
  const tone = useTone();
  const tones = useMemo(() => ramp(tone), [tone]);
  const paint: Paint = (frame, tick) =>
    glow(frame, tones, 0.6, (_, v) => 0.2 + 0.62 * ((v + tick * 0.05 + seed * 0.37) % 1));
  return <Dither paint={paint} live className="fill" />;
}

export function Searching() {
  const tone = useTone();
  const tones = useMemo(() => ramp(tone), [tone]);
  const paint: Paint = (frame, tick) =>
    glow(frame, tones, 0.66, (u, v) => {
      const height = 1.25 - ((tick * 0.05) % 1.5);
      const near = Math.exp(-(((v - height) / 0.3) ** 2));
      return 0.16 + 0.66 * near * (1 - 0.4 * Math.abs(u - 0.5) * 2);
    });
  return <Dither paint={paint} live className="fill" />;
}

const SETTLE = 1500;
export function Settle({ since }: { since: number }) {
  const [on, setOn] = useState(() => !still() && performance.now() - since < SETTLE);
  useEffect(() => {
    const id = setTimeout(() => setOn(false), Math.max(0, SETTLE - (performance.now() - since)));
    return () => clearTimeout(id);
  }, [since]);
  if (!on) return null;
  const paint: Paint = (frame) =>
    glow(frame, mint, 0.8, (_, v) => v + 0.08 - ((performance.now() - since) / SETTLE) * 1.1);
  return <Dither paint={paint} live className="fill" />;
}
