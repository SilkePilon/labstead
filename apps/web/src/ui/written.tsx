import { type RefObject, useLayoutEffect, useRef } from 'react';
import { hex } from '../dither/engine';
import { footlight } from '../dither/footlight';
import { tintNow, useTint } from '../state/look';

const SPILL = 6;
const GAP = 12;
const SHORTEST = 24;
export function Written({
  field,
  text,
  on,
}: {
  field: RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  text: string;
  on: boolean;
}) {
  const tint = useTint();
  const host = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLSpanElement>(null);
  const lamp = useRef<ReturnType<typeof footlight> | null>(null);
  const indent = useRef(0);
  const last = useRef('');
  useLayoutEffect(() => {
    const made = footlight(host.current!, hex(tintNow()), 1, SPILL);
    lamp.current = made;
    return () => made.stop();
  }, []);
  useLayoutEffect(() => lamp.current?.tone(hex(tint)), [tint]);
  useLayoutEffect(() => {
    const look = getComputedStyle(field.current!);
    indent.current = parseFloat(look.paddingLeft) || 0;
    Object.assign(ruler.current!.style, {
      fontFamily: look.fontFamily,
      fontSize: look.fontSize,
      fontWeight: look.fontWeight,
      letterSpacing: look.letterSpacing,
    });
  }, [on]);
  useLayoutEffect(() => {
    const node = field.current!;
    const left = node.offsetLeft + indent.current;
    const right =
      left + Math.max(SHORTEST, Math.min(node.clientWidth - indent.current - GAP, ruler.current!.offsetWidth));
    const next = on ? `${left} ${right}` : '';
    if (next === last.current) return;
    last.current = next;
    lamp.current?.move(on ? { left, right, power: 1 } : null);
  });
  return (
    <>
      <span ref={ruler} className="ruler" aria-hidden>
        {text}
      </span>
      <div ref={host} className="light" aria-hidden />
    </>
  );
}
