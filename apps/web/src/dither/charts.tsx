import {
  type CSSProperties,
  createContext,
  type PointerEvent,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';
import { useTint } from '../state/look';
import type { Cell, Level } from '../ui/days';
import { type Turn, useWheel } from '../ui/wheel';
import { type Frame, hex, limit4, mix, mount, type Paint, pass8, type Rgb, WHITE } from './engine';
import type { Feed } from './feed';

export const Zoom = createContext(1);

export function Dither({
  paint,
  live = false,
  cell,
  className,
  style,
}: {
  paint: Paint;
  live?: boolean;
  cell?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const zoom = useContext(Zoom);
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(paint);
  const mounted = useRef<ReturnType<typeof mount> | null>(null);
  useLayoutEffect(() => {
    latest.current = paint;
    mounted.current?.draw();
  }, [paint]);
  useEffect(() => {
    const canvas = mount(host.current!, () => latest.current, live, cell, zoom);
    mounted.current = canvas;
    return () => {
      canvas.stop();
      mounted.current = null;
    };
  }, [live, cell, zoom]);
  return <div ref={host} aria-hidden className={`plot ${className ?? ''}`} style={style} />;
}

export function useTone(tone?: string): Rgb {
  const tint = useTint();
  return hex(tone ?? tint);
}

const smooth = (t: number) => {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
};

interface Curve {
  at: (cell: number) => number;
  shift?: number;
  tone: Rgb;
  fade?: boolean;
  dimFrom?: number;
  height?: number;
  rest?: boolean;
}

export function curve(
  frame: Frame,
  { at, shift = 0, tone, fade = true, dimFrom = Infinity, height = frame.height, rest }: Curve,
) {
  const { width } = frame;
  const light = mix(tone, WHITE, 0.8);
  const low = tone.map((v) => v * 0.28) as unknown as Rgb;
  const mid = tone.map((v) => v * 0.6) as unknown as Rgb;
  const k = 1 - 1.5 / height;
  const base = frame.height - height;
  for (let cx = 0; cx < width; cx++) {
    const c = cx + shift;
    const raw = at(c + 0.5);
    if (!Number.isFinite(raw)) {
      if (rest && (c & 3) < 2) frame.dot(cx, frame.height - 1, mid, 0.5);
      continue;
    }
    const v = raw * k + 0.5 / height;
    const past = at(c - 0.5) || raw;
    const next = at(c + 1.5) || raw;
    const floor = Math.min(raw, past, next) * k - 0.2 / height;
    const roof = Math.max(raw, past, next) * k + 1.2 / height;
    const slope = (next - past) * 0.5 * k * height;
    const steep = Math.sqrt(1 + slope * slope);
    const soft = fade ? smooth(cx / (width * 0.1)) * 0.6 + 0.4 : 1;
    const dim = cx >= dimFrom ? 0.42 : 1;
    for (let cy = 0; cy < height; cy++) {
      const y = (height - cy - 0.5) / height;
      const d = (y - v) * height;
      let tint = 0;
      if (Math.abs(d) < 0.7 || (Math.abs(d / steep) < 0.7 && y > floor && y < roof)) tint = 1;
      else if (d < 0) tint = 0.22 + 0.5 * Math.min(1, y / Math.max(v, 1e-3)) ** 1.6;
      else continue;
      const scaled = tint * soft * 3;
      let ink = Math.floor(scaled);
      ink = Math.min(3, ink + (scaled - ink >= limit4(c & 1023, cy) ? 1 : 0));
      if (!ink) continue;
      if (ink === 3) frame.dot(cx, cy + base, light, dim);
      else if (ink === 2) frame.dot(cx, cy + base, mid, 0.6 * dim);
      else frame.dot(cx, cy + base, low, 0.28 * dim);
    }
  }
}

const CELL = 2;
export function LiveGraph({
  feed,
  tone,
  className,
  slot = 10,
}: {
  feed: Feed;
  tone?: string;
  className?: string;
  slot?: number;
}) {
  const color = useTone(tone);
  const paint: Paint = (frame) => {
    const wide = (feed.every * CELL) / slot;
    const end = Math.floor(feed.now() / wide);
    const shift = end - frame.width;
    const top = feed.top(shift * wide, end * wide);
    curve(frame, { at: (c) => feed.at(c * wide) / top, shift, tone: color, rest: true });
  };
  return <Dither paint={paint} live className={className} />;
}

export const between = (values: readonly (number | null)[], u: number) => {
  const p = Math.max(0, Math.min(1, u)) * (values.length - 1);
  const i = Math.floor(p);
  const a = values[i];
  const b = values[Math.min(values.length - 1, i + 1)];
  if (a == null || b == null) return NaN;
  const t = p - i;
  return a + (b - a) * t * t * (3 - 2 * t);
};

export interface HoverProps {
  hover?: number | null;
  onHover?: (u: number | null) => void;
}
export function hoverHandlers(onHover?: (u: number | null) => void) {
  if (!onHover) return {};
  const read = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    onHover(Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)));
  };
  return { onPointerMove: read, onPointerDown: read, onPointerLeave: () => onHover(null) };
}

export function Area({
  values,
  top,
  tone,
  hover = null,
  onHover,
  onTurn,
  mark,
  forecast = 0,
  fade,
  className,
}: {
  values: readonly (number | null)[];
  top?: number;
  tone?: string;
  mark?: number;
  forecast?: number;
  fade?: boolean;
  onTurn?: Turn;
  className?: string;
} & HoverProps) {
  const box = useRef<HTMLDivElement>(null);
  useWheel(box, onTurn, { pause: 170 });
  const color = useTone(tone);
  const peak = top ?? Math.max(...values.map((v) => v ?? 0), 0.0001) * 1.12;
  const paint: Paint = (frame) => {
    const { width, height } = frame;
    curve(frame, {
      at: (c) => between(values, c / width) / peak,
      tone: color,
      fade,
      dimFrom: forecast ? Math.round(width * (1 - forecast)) : Infinity,
    });
    if (mark !== undefined)
      for (let y = 0; y < height; y++) frame.dot(Math.round(width * mark), y, WHITE, y % 2 ? 0.55 : 0.2);
    if (hover !== null) {
      const x = Math.min(width - 1, Math.round(width * hover));
      for (let y = 0; y < height; y++) frame.dot(x, y, WHITE, 0.6);
    }
  };
  return (
    <div ref={box} className={`plot-box ${className ?? ''}`} {...hoverHandlers(onHover)}>
      <Dither paint={paint} className="fill" />
    </div>
  );
}

export function Duo({ up, down, className }: { up: Feed; down: Feed; className?: string }) {
  const color = useTone();
  const paint: Paint = (frame) => {
    const wide = down.every / 5;
    const end = Math.floor(down.now() / wide);
    const shift = end - frame.width;
    const top = Math.max(down.top(shift * wide, end * wide), up.top(shift * wide, end * wide));
    curve(frame, { at: (c) => down.at(c * wide) / top, shift, tone: color });
    const light = mix(color, WHITE, 0.5);
    for (let cx = 0; cx < frame.width; cx++) {
      const value = up.at((cx + shift) * wide) / top;
      if (Number.isFinite(value)) frame.dot(cx, frame.height - 1 - Math.round(value * (frame.height - 2)), light, 0.9);
    }
  };
  return <Dither paint={paint} live className={className} />;
}

export function Meter({
  value,
  parts,
  segments = 0,
  tone,
  rows = 6,
  className,
}: {
  value?: number;
  parts?: { value: number; tone: string }[];
  segments?: number;
  tone?: string;
  rows?: number;
  className?: string;
}) {
  const color = useTone(tone);
  const paint: Paint = (frame) => {
    const { width, height } = frame;
    const tile = segments > 1 ? (width + 1) / segments : 0;
    const gap = (x: number) => tile > 0 && x - Math.floor(x / tile) * tile >= tile - 1;
    const run = (from: number, to: number, ink: Rgb) => {
      for (let x = from; x < to; x++) {
        if (gap(x)) continue;
        const far = to - 1 - x;
        const level = far < 1 ? 1 : Math.max(5 / 16, 1 - ((far - 0.5) / 36) * (11 / 16));
        for (let y = 0; y < height; y++) if (pass8(7 - (far & 7), y, level)) frame.dot(x, y, ink);
      }
    };
    for (let x = 0; x < width; x++)
      if (!gap(x)) for (let y = 0; y < height; y++) frame.dot(x, y, parts ? WHITE : color, parts ? 0.08 : 0.16);
    if (parts) {
      let at = 0;
      for (const part of parts) {
        const wide = Math.round(width * part.value);
        run(at, Math.max(at, at + wide - 1), hex(part.tone));
        at += wide;
      }
    } else run(0, Math.round(width * Math.max(0, Math.min(1, value ?? 0))), color);
  };
  return <Dither paint={paint} className={`meter ${className ?? ''}`} style={{ height: rows * 2 }} />;
}

export interface Stack {
  key: string;
  parts: { value: number; tone: string }[];
}
export function Bars({
  stacks,
  hover = null,
  onHover,
  top,
  className,
}: {
  stacks: Stack[];
  hover?: number | null;
  onHover?: (index: number | null) => void;
  top?: number;
  className?: string;
}) {
  const tint = useTint();
  const totals = stacks.map((s) => s.parts.reduce((sum, p) => sum + p.value, 0));
  const peak = top ?? Math.max(...totals, 0.0001);
  const paint: Paint = (frame) => {
    const { width, height } = frame;
    const step = width / stacks.length;
    stacks.forEach((stack, index) => {
      const left = Math.round(index * step);
      const wide = Math.max(1, Math.round((index + 1) * step) - left - (step > 4 ? 2 : 1));
      const strength = hover === null || hover === index ? 1 : 0.38;
      let floor = height;
      for (const part of stack.parts) {
        if (part.value <= 0) continue;
        const tall = Math.max(1, Math.round((part.value / peak) * (height - 2)));
        const ink = hex(part.tone === 'tint' ? tint : part.tone);
        const top_ = Math.max(0, floor - tall);
        for (let x = left; x < left + wide; x++)
          for (let y = top_; y < floor; y++) {
            if (y === top_) frame.dot(x, y, ink, strength);
            else if (pass8(x, y, ((floor - y) / tall) * 0.78 + 0.08)) frame.dot(x, y, ink, strength * 0.85);
          }
        floor -= tall + 1;
      }
      if (floor === height) for (let x = left; x < left + wide; x++) frame.dot(x, height - 1, WHITE, 0.12);
    });
  };
  const at = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    onHover?.(
      Math.max(0, Math.min(stacks.length - 1, Math.floor(((event.clientX - box.left) / box.width) * stacks.length))),
    );
  };
  return (
    <div
      className={`plot-box ${className ?? ''}`}
      onPointerMove={onHover && at}
      onPointerDown={onHover && at}
      onPointerLeave={onHover && (() => onHover(null))}
    >
      <Dither paint={paint} className="fill" />
    </div>
  );
}

const inked = (level: Level, x: number, y: number) =>
  level === 4 ||
  (level === 3 && !((x + y) % 2 === 1 && x % 2 === 1)) ||
  (level === 2 && (x + y) % 2 === 0) ||
  (level === 1 && x % 2 === 0 && y % 2 === 0);

export function Weave({
  rows,
  hover = null,
  onHover,
  gap = 1,
  className,
}: {
  rows: (Cell | null)[][];
  hover?: [number, number] | null;
  onHover?: (at: [number, number] | null) => void;
  gap?: number;
  className?: string;
}) {
  const color = useTone();
  const columns = rows[0]?.length ?? 1;
  const paint: Paint = (frame) => {
    const { width, height } = frame;
    const stepX = width / columns;
    const stepY = height / rows.length;
    rows.forEach((row, r) => {
      const top = Math.round(r * stepY);
      const tall = Math.round((r + 1) * stepY) - top - gap;
      row.forEach((cell, c) => {
        if (!cell) return;
        const left = Math.round(c * stepX);
        const wide = Math.round((c + 1) * stepX) - left - gap;
        const lit = hover?.[0] === r && hover[1] === c;
        const ink = cell.tone ? hex(cell.tone) : color;
        const strength = lit ? 1 : cell.level > 2 ? 0.95 : cell.level === 2 ? 0.7 : 0.45;
        for (let y = 0; y < tall; y++)
          for (let x = 0; x < wide; x++) {
            if (inked(cell.level, x, y)) frame.dot(left + x, top + y, ink, strength);
            else frame.dot(left + x, top + y, WHITE, lit ? 0.3 : 0.05);
          }
      });
    });
  };
  const at = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const c = Math.floor(((event.clientX - box.left) / box.width) * columns);
    const r = Math.floor(((event.clientY - box.top) / box.height) * rows.length);
    onHover?.(rows[r]?.[c] ? [r, c] : null);
  };
  return (
    <div
      className={`plot-box ${className ?? ''}`}
      onPointerMove={onHover && at}
      onPointerDown={onHover && at}
      onPointerLeave={onHover && (() => onHover(null))}
    >
      <Dither paint={paint} className="fill" />
    </div>
  );
}
