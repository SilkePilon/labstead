import { type KeyboardEvent, type PointerEvent as ReactPointer, useMemo } from 'react';
import { Dither } from '../../dither/charts';
import { type Paint, type Rgb, ramp, shade } from '../../dither/engine';

const PARTS = 120;
const STEP = 0.05;
const clamp = (value: number) => Math.max(0, Math.min(1, value));
export function Strip({
  label,
  word,
  value,
  toneAt,
  fills,
  disabled,
  onChange,
}: {
  label: string;
  word: string;
  value: number | undefined;
  toneAt: (u: number) => Rgb;
  fills?: boolean;
  disabled?: boolean;
  onChange: (u: number, moving: boolean) => void;
}) {
  const tones = useMemo(() => Array.from({ length: PARTS }, (_, i) => ramp(toneAt((i + 0.5) / PARTS))), [toneAt]);
  const paint = useMemo<Paint>(
    () => (frame) => {
      const end = fills ? (value ?? 0) * frame.width : frame.width;
      for (let x = 0; x < end; x++) {
        const u = (x + 0.5) / frame.width;
        const light = fills ? 0.34 + 0.54 * (x / end) ** 1.8 : 0.78;
        const tone = tones[Math.min(PARTS - 1, Math.floor(u * PARTS))]!;
        for (let y = 0; y < frame.height; y++) shade(frame, tone, x, y, light);
      }
    },
    [tones, fills, value],
  );
  const press = (event: ReactPointer<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    const at = (x: number) => clamp((x - box.left) / box.width);
    let last = at(event.clientX);
    onChange(last, true);
    const move = (e: PointerEvent) => onChange((last = at(e.clientX)), true);
    const end = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      onChange(last, false);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  };
  const keys = (event: KeyboardEvent) => {
    const way = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (!way) return;
    event.preventDefault();
    onChange(clamp((value ?? 0.5) + way * STEP), false);
  };
  return (
    <div className="strip-row">
      <p>
        <span>{label}</span>
        <b className="tab">{word}</b>
      </p>
      <div
        className="strip-track"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round((value ?? 0) * 100)}
        aria-valuetext={word}
        aria-disabled={disabled}
        {...(!disabled && { onPointerDown: press, onKeyDown: keys })}
      >
        <Dither paint={paint} className="fill" />
        {value !== undefined && <i style={{ left: `calc(${value} * (100% - 20px) + 10px)` }} />}
      </div>
    </div>
  );
}
