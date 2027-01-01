import { useLayoutEffect, useRef } from 'react';
import { Dither, useTone } from './charts';
import { mint, mix, mount, type Paint, pass8, still, WHITE } from './engine';

export function Wire({ offset = 0, className }: { offset?: number; className?: string }) {
  const tone = useTone();
  const light = mix(tone, WHITE, 0.8);
  const paint: Paint = (frame, tick) => {
    const { width, height } = frame;
    const mid = Math.floor(height / 2);
    const gap = Math.max(34, width * 0.9);
    const head = ((tick * 1.5 + offset * 17) % gap) - 4;
    for (let x = 0; x < width; x++) {
      if (x % 3 === 0) frame.dot(x, mid, tone, 0.38);
      const behind = head - x;
      if (behind < 0 || behind > 16) continue;
      const fade = 1 - behind / 16;
      for (let y = -1; y <= 1; y++)
        if (pass8(x - Math.floor(head), mid + y, y ? fade * fade * 0.9 : fade + 0.15))
          frame.dot(x, mid + y, behind < 3 ? light : tone, 0.95);
    }
  };
  return <Dither paint={paint} live className={className ?? 'wire'} />;
}

export function Link({ state, className }: { state: 'busy' | 'on' | 'off'; className?: string }) {
  const tone = useTone();
  const light = mix(tone, WHITE, 0.8);
  const paint: Paint = (frame, tick) => {
    const { width, height } = frame;
    const mid = Math.floor(height / 2);
    if (state === 'off') {
      const hole = Math.min(26, width * 0.16);
      for (let x = 0; x < width; x += 3) if (Math.abs(x - width / 2) > hole) frame.dot(x, mid, WHITE, 0.22);
      return;
    }
    const lanes: [y: number, way: 1 | -1, speed: number, count: number, tail: number][] =
      state === 'busy'
        ? [
            [mid - 3, 1, 2.6, 4, 26],
            [mid + 3, -1, 1.7, 2, 14],
          ]
        : [[mid, 1, 1.3, 1, 14]];
    for (const [y, way, speed, count, tail] of lanes) {
      for (let x = 0; x < width; x += 3) frame.dot(x, y, tone, 0.3);
      const loop = width + tail + 8;
      for (let n = 0; n < count; n++) {
        const run = Math.floor((tick * speed + (n * loop) / count + n * n * 7) % loop);
        const head = way === 1 ? run : width - 1 - run;
        for (let i = 0; i < tail; i++) {
          const fade = 1 - i / tail;
          const x = head - way * i;
          for (let dy = -1; dy <= 1; dy++)
            if (pass8(i, y + dy, dy ? fade * fade * 0.85 : fade * 0.9 + 0.15))
              frame.dot(x, y + dy, i < 4 ? light : tone, 0.95);
        }
      }
    }
  };
  return <Dither paint={paint} live={state !== 'off'} className={className} />;
}

const PASS = 260;
const TAIL = 18;
export function Passed({ after, className }: { after?: number; className?: string }) {
  const tone = useTone();
  const host = useRef<HTMLDivElement>(null);
  const old = useRef(tone);
  useLayoutEffect(() => {
    const began = after === undefined || still() ? -Infinity : performance.now() + after;
    const paint: Paint = (frame) => {
      const { width, height } = frame;
      const mid = Math.floor(height / 2);
      const head = Math.min(width + TAIL, Math.floor(((performance.now() - began) / PASS) * (width + TAIL)));
      for (let x = 0; x < width; x += 3) frame.dot(x, mid, x <= head ? mint[3]! : old.current, x <= head ? 0.62 : 0.3);
      for (let i = 0; i < TAIL; i++) {
        const x = head - i;
        const fade = 1 - i / TAIL;
        if (x >= 0 && x < width)
          for (let dy = -1; dy <= 1; dy++)
            if (pass8(i, mid + dy, dy ? fade * fade * 0.9 : fade + 0.15))
              frame.dot(x, mid + dy, mint[i < 5 ? 4 : 3]!, 0.95);
      }
    };
    const canvas = mount(host.current!, () => paint, false);
    let id = 0;
    const loop = () => {
      canvas.draw();
      id = performance.now() < began + PASS + 80 ? requestAnimationFrame(loop) : 0;
    };
    if (began > 0) id = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(id);
      canvas.stop();
    };
  }, []);
  return <div ref={host} aria-hidden className={`plot ${className ?? ''}`} />;
}
