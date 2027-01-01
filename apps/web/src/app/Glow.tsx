import { useEffect, useMemo, useRef } from 'react';
import { hex } from '../dither/engine';
import { mountGlow } from '../dither/glow';
import { useIssues } from '../live/hooks';
import { session } from '../live/session';
import { look, useTint } from '../state/look';
import { useUi } from '../state/ui';

const tones = { warn: '#f2b979', bad: '#f08a90' };
const peaks = { glow: 0.98, soft: 0.42, plain: 0 };
const place = { x: 0.5, y: 0.36, wide: 0.5, tall: 0.5 };
const machines: ReadonlySet<string | undefined> = new Set(['machine', 'platform']);

export function Glow() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const glow = useRef<ReturnType<typeof mountGlow> | null>(null);
  const tint = useTint();
  const ground = look.use((now) => now.ground);
  const health = look.use((now) => now.health);
  const state = session.use((now) => now.boot?.state);
  const ready = state === 'ready';
  const { issues } = useIssues();
  const preview = useUi((now) => now.preview);
  const light = useUi((now) => now.light);
  const spark = useUi((now) => now.spark);
  const wave = useUi((now) => now.wave);
  const bad = issues.filter((issue) => issue.tone === 'bad');
  const real = !ready || !bad.length ? null : bad.some((issue) => machines.has(issue.kind)) ? 'bad' : 'warn';
  const mood = health ? (preview ?? real) : null;
  const shown = useMemo(
    () => ({ tone: hex(mood ? tones[mood] : tint), peak: ready ? peaks[ground] : 0, ...place, ...light }),
    [mood, tint, ground, ready, light],
  );

  useEffect(() => {
    glow.current = mountGlow(canvas.current!, shown);
    return () => glow.current?.stop();
  }, []);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else glow.current?.set(shown);
  }, [shown]);
  useEffect(() => {
    if (spark) glow.current?.turnOn(spark.x, spark.y, shown);
  }, [spark]);
  const before = useRef(real);
  useEffect(() => {
    if ((before.current && !real && health) || wave) glow.current?.pulse();
    before.current = real;
  }, [real, wave]);
  return <canvas ref={canvas} className="glow" aria-hidden />;
}
