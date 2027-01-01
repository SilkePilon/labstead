import type { PointerEvent } from 'react';
import { Dither, useTone } from './charts';
import { hex, type Paint, pass8, type Rgb, WHITE } from './engine';

export interface Mark {
  at: number;
  bad: boolean;
}
export interface Span {
  from: number;
  marks: Mark[];
}
export interface Spot {
  row: number;
  u: number;
}
const RED = hex('#e05a65');
const AMBER = hex('#e5a95e');
const HALF = 1.6;

export function spans(rows: Span[], tint: Rgb, tall: number, hover: Spot | null): Paint {
  return (frame) => {
    const { width, height } = frame;
    const lane = height / rows.length;
    const cursor = hover && Math.min(width - 2, Math.max(1, Math.floor(hover.u * width)));
    rows.forEach(({ from, marks }, i) => {
      const top = Math.round((i + 0.5) * lane - tall / 2);
      const spots = marks.map((m) => ({ ...m, x: Math.max(HALF, Math.min(width - HALF, m.at * width)) }));
      const start = Math.round(from * width);
      for (let x = 0; x < width; x++) {
        let mark: Mark | null = null;
        let gap = Infinity;
        for (const s of spots) {
          const far = Math.abs(x + 0.5 - s.x);
          if (far < gap) [gap, mark] = [far, s];
        }
        if (gap > HALF && gap <= HALF + 1.2) continue;
        const ink = gap <= HALF ? (mark!.bad ? RED : AMBER) : null;
        const level = 0.3 + 0.5 * (x / width);
        for (let y = 0; y < tall; y++) {
          if (ink) frame.dot(x, top + y, ink);
          else if (x < start) frame.dot(x, top + y, tint, 0.12);
          else if (pass8(x, y, level)) frame.dot(x, top + y, tint, 0.95);
          else frame.dot(x, top + y, tint, 0.16);
        }
      }
      if (cursor === null) return;
      const own = hover!.row === i;
      for (let y = own ? -1 : 0; y < tall + (own ? 1 : 0); y++)
        for (let x = -1; x <= 1; x++) frame.dot(cursor + x, top + y, WHITE, own ? 1 : 0.6);
    });
  };
}

export function closest(u: number, count: number, marks: Mark[]) {
  let best = Math.min(count - 1, Math.floor(u * count));
  let gap = 0.022;
  for (const { at } of marks)
    if (Math.abs(at - u) <= gap) [gap, best] = [Math.abs(at - u), Math.min(count - 1, Math.floor(at * count))];
  return best;
}

export function Spans({
  rows,
  tall = 6,
  hover = null,
  onHover,
  className,
}: {
  rows: Span[];
  tall?: number;
  hover?: Spot | null;
  onHover?: (at: Spot | null) => void;
  className?: string;
}) {
  const tint = useTone();
  const read = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const row = Math.floor(((event.clientY - box.top) / box.height) * rows.length);
    onHover?.({
      row: Math.max(0, Math.min(rows.length - 1, row)),
      u: Math.max(0, Math.min(0.9999, (event.clientX - box.left) / box.width)),
    });
  };
  return (
    <div
      className={`spans ${className ?? ''}`}
      onPointerMove={onHover && read}
      onPointerDown={onHover && read}
      onPointerLeave={onHover && (() => onHover(null))}
    >
      <Dither paint={spans(rows, tint, tall, hover)} className="fill" />
    </div>
  );
}
