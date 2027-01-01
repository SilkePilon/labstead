import { useMemo } from 'react';
import { Dither, Zoom } from '../dither/charts';
import { hex, type Paint, ramp } from '../dither/engine';
import { glow } from '../dither/trouble';
import type { Placed, Size } from '../state/boards';
import { Pressable } from '../ui/press';
import { Inside } from './Inside';
import { GAP, ROW } from './pack';

export const natural = (size: Size) => {
  const [w, h] = size.split('x').map(Number) as [number, number];
  return { width: w * 151 + (w - 1) * GAP, height: h * ROW + (h - 1) * GAP };
};

export function Mini({ widget, scale }: { widget: Placed; scale: number }) {
  const { width, height } = natural(widget.size);
  return (
    <span className="mini-box" style={{ width: width * scale, height: height * scale }} inert>
      <span className="mini-tile" style={{ width, height, transform: `scale(${scale})` }}>
        <Zoom value={scale}>
          <Inside widget={widget} />
        </Zoom>
      </span>
    </span>
  );
}

export function Thumb({
  widget,
  scale,
  label,
  on,
  onPick,
}: {
  widget: Placed;
  scale: number;
  label: string;
  on: boolean;
  onPick: () => void;
}) {
  return (
    <Pressable className="thumb" aria-label={label} aria-pressed={on} onClick={onPick}>
      <Mini widget={widget} scale={scale} />
      <span>{label}</span>
    </Pressable>
  );
}

export function Backdrop({
  tone,
  peak,
  label,
  on,
  onPick,
}: {
  tone: string;
  peak: number;
  label: string;
  on: boolean;
  onPick: () => void;
}) {
  const paint = useMemo<Paint>(() => {
    const tones = ramp(hex(tone));
    return (frame) => {
      if (peak) glow(frame, tones, peak, (u, v) => Math.exp(-(((u - 0.5) / 0.42) ** 2) - ((v - 0.62) / 0.52) ** 2));
    };
  }, [tone, peak]);
  return (
    <button type="button" className="thumb" aria-label={label} aria-pressed={on} onClick={onPick}>
      <span className="mini-box backdrop">
        <Dither paint={paint} className="fill" />
      </span>
      <span>{label}</span>
    </button>
  );
}
