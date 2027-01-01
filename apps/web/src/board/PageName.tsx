import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { hex } from '../dither/engine';
import { underline } from '../dither/underline';
import { tintNow, useTint } from '../state/look';
import { patchBoard } from '../state/pages';

export function PageName({ name }: { name: string }) {
  const tint = useTint();
  const [text, setText] = useState(name);
  const host = useRef<HTMLSpanElement>(null);
  const line = useRef<ReturnType<typeof underline> | null>(null);
  const spot = useRef(0.5);
  const drop = useRef(false);
  useLayoutEffect(() => {
    const made = underline(host.current!, hex(tintNow()));
    line.current = made;
    return () => made.stop();
  }, []);
  useLayoutEffect(() => line.current?.tone(hex(tint)), [tint]);
  useEffect(() => setText(name), [name]);

  const save = () => {
    const next = text.trim();
    if (drop.current || !next || next === name) return setText(name);
    patchBoard({ name: next });
  };
  return (
    <span className="page-name" data-text={text || ' '}>
      <input
        aria-label="Page name"
        size={1}
        value={text}
        maxLength={24}
        spellCheck={false}
        autoComplete="off"
        onPointerDown={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          spot.current = (e.clientX - box.left) / box.width;
        }}
        onFocus={() => {
          drop.current = false;
          line.current?.turn(true, spot.current);
        }}
        onBlur={() => {
          line.current?.turn(false);
          spot.current = 0.5;
          save();
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== 'Escape') return;
          e.preventDefault();
          e.stopPropagation();
          drop.current = e.key === 'Escape';
          e.currentTarget.blur();
        }}
      />
      <span ref={host} className="dots" aria-hidden />
    </span>
  );
}
