import { type KeyboardEvent, type PointerEvent, useContext, useLayoutEffect, useRef, useState } from 'react';
import { between, curve, useTone, Zoom } from './charts';
import { hex, mix, mount, type Paint, pass8, still, WHITE } from './engine';

const RED = hex('#e05a65');
const AMBER = hex('#e5a95e');
const ROOF = 0.9;
const FLOOR = 0.34;

const evenly = (v: number) => {
  const step = 2 ** (Math.floor(Math.log2(v)) - 2);
  return Math.ceil(v / step - 1e-6) * step;
};
interface Glide {
  from: number;
  to: number;
  since: number;
  time: number;
}
const glide = (from: number, to: number, time = 0): Glide => ({
  from,
  to,
  since: performance.now(),
  time: still() ? 0 : time,
});
const at = ({ from, to, since, time }: Glide, now: number) =>
  now - since >= time ? to : from + (to - from) * (1 - (1 - Math.max(0, now - since) / time) ** 3);
const runs = ({ since, time }: Glide, now: number) => now - since < time;

interface Grab {
  point: number;
  gap: Glide;
  read: (event: PointerEvent<HTMLElement>) => number;
}
export interface LimitProps {
  values: number[];
  peak?: number;
  limit: number;
  reserved?: number;
  label: string;
  text: string;
  min: number;
  max: number;
  moving: boolean;
  snap: (value: number) => number;
  onMove: (value: number) => void;
  onTurn: (steps: number) => void;
  onDone: () => void;
}
export function LimitChart({
  values,
  peak: known = 0,
  limit,
  reserved,
  label,
  text,
  min,
  max,
  moving,
  snap,
  onMove,
  onTurn,
  onDone,
}: LimitProps) {
  const tint = useTone();
  const zoom = useContext(Zoom);
  const [held, setHeld] = useState(false);
  const plot = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const canvas = useRef<ReturnType<typeof mount> | null>(null);

  const peak = Math.max(known, ...values.filter(Number.isFinite));
  const fit = (value: number) => evenly(Math.max(peak * (value > 0 ? 1.16 : 1.5), value * 1.24));
  const scene = useRef<{
    line: Glide;
    base: Glide;
    grab: Grab | null;
    now: { line: number; top: number };
    frame: number;
  } | null>(null);
  scene.current ??= {
    line: glide(limit, limit),
    base: glide(fit(limit), fit(limit)),
    grab: null,
    now: { line: limit, top: fit(limit) },
    frame: 0,
  };
  const s = scene.current;

  const free = limit <= 0;
  const over = !free && limit < peak;
  const near = !free && !over && limit < peak * 1.08;
  const tone = over ? RED : near ? AMBER : tint;
  const paint: Paint = (frame) => {
    const { width, height } = frame;
    const { top } = s.now;
    const line = Math.round(height * (1 - s.now.line / top));
    const reach = Math.min(height - line, Math.round(height * 0.34));
    const roof = (x: number) => height * (1 - between(values, (x + 0.5) / width) / top);
    if (!free)
      for (let y = line + 1; y < line + reach; y++) {
        const strength = (1 - (y - line) / reach) ** 1.6 * 0.72;
        for (let x = 0; x < width; x++) if (y < roof(x) && pass8(x, y, strength)) frame.dot(x, y, tone, 0.5);
      }
    curve(frame, { at: (c) => between(values, c / width) / top, tone: tint, fade: false });
    if (over)
      for (let x = 0; x < width; x++)
        for (let y = Math.max(0, Math.round(roof(x))); y < line; y++) if (pass8(x, y, 0.8)) frame.dot(x, y, RED, 0.95);
    if (reserved) {
      const y = Math.round(height * (1 - reserved / top));
      for (let x = 0; x < width; x++) if (x % 5 < 2) frame.dot(x, y, WHITE, 0.4);
    }
    const light = mix(tone, WHITE, 0.55);
    if (!free) for (let x = 0; x < width; x++) frame.dot(x, line, light, 1);
  };
  const latest = useRef(paint);
  latest.current = paint;

  const run = () => {
    cancelAnimationFrame(s.frame);
    const now = performance.now();
    const line = s.grab ? s.grab.point + at(s.grab.gap, now) : at(s.line, now);
    s.now = { line, top: Math.max(at(s.base, now), line / ROOF) };
    canvas.current?.draw();
    handle.current?.style.setProperty('bottom', `${(line / s.now.top) * 100}%`);
    if (runs(s.base, now) || runs(s.grab ? s.grab.gap : s.line, now)) s.frame = requestAnimationFrame(run);
  };
  useLayoutEffect(() => {
    const made = mount(plot.current!, () => latest.current, false, undefined, zoom);
    canvas.current = made;
    return () => {
      cancelAnimationFrame(s.frame);
      made.stop();
      canvas.current = null;
    };
  }, [zoom]);
  useLayoutEffect(() => {
    const { line, top } = s.now;
    if (!s.grab) s.line = glide(line, limit, 170);
    const share = limit / top;
    const fits = moving || held || (limit > 0 && share >= FLOOR && share < ROOF + 0.02);
    s.base = glide(top, fits ? top : fit(limit), fits ? 0 : 340);
    run();
  }, [limit, moving, held, peak]);
  useLayoutEffect(() => canvas.current?.draw(), [tint, reserved]);

  const pull = (event: PointerEvent<HTMLElement>) => {
    s.grab!.point = s.grab!.read(event);
    onMove(snap(s.grab!.point));
    run();
  };
  const press = (event: PointerEvent<HTMLElement>) => {
    const onGrip = event.target === handle.current;
    if (free || event.button || (event.pointerType === 'touch' && !onGrip)) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const { bottom, height } = event.currentTarget.getBoundingClientRect();
    const { line, top } = s.now;
    const under = (y: number) => ((bottom - y) / height) * top;
    const shift = onGrip ? line - under(event.clientY) : 0;
    const read = (e: PointerEvent<HTMLElement>) => Math.max(min, Math.min(max, under(e.clientY) + shift));
    s.grab = { point: line, gap: glide(line - read(event), 0, 130), read };
    setHeld(true);
    pull(event);
  };
  const drop = () => {
    if (!s.grab) return;
    s.grab = null;
    setHeld(false);
    onDone();
  };
  const keys = (event: KeyboardEvent) => {
    const steps = { ArrowUp: 1, ArrowRight: 1, PageUp: 4, ArrowDown: -1, ArrowLeft: -1, PageDown: -4 }[event.key];
    if (!steps) return;
    event.preventDefault();
    onTurn(steps);
  };
  return (
    <div
      className="limit-box"
      data-held={held || moving || undefined}
      data-free={free || undefined}
      data-tone={over ? 'bad' : near ? 'warn' : undefined}
      onPointerDown={press}
      onPointerMove={(event) => s.grab && pull(event)}
      onPointerUp={drop}
      onPointerCancel={drop}
    >
      <div ref={plot} aria-hidden className="plot fill" />
      <button
        ref={handle}
        type="button"
        role="slider"
        aria-orientation="vertical"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={limit}
        aria-valuetext={text}
        className="limit-grip"
        onKeyDown={keys}
        onBlur={() => !s.grab && onDone()}
      >
        Limit
      </button>
    </div>
  );
}
