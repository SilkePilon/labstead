import { useLayoutEffect, useRef } from 'react';
import { hex } from '../dither/engine';
import { underline } from '../dither/underline';
import { tintNow } from '../state/look';

interface Props {
  value: string;
  onValue: (value: string) => void;
  onEnter?: () => void;
  onLeave?: () => void;
  focus?: boolean;
}
export function Name({ value, onValue, onEnter, onLeave, focus }: Props) {
  const host = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const line = useRef<ReturnType<typeof underline> | null>(null);
  useLayoutEffect(() => {
    const made = underline(host.current!, hex(tintNow()));
    line.current = made;
    if (focus && matchMedia('(pointer: fine)').matches) input.current?.focus({ preventScroll: true });
    return () => made.stop();
  }, []);
  return (
    <span className="page-name acc-name" data-text={value || 'Name'}>
      <input
        ref={input}
        aria-label="Name"
        placeholder="Name"
        size={1}
        value={value}
        maxLength={40}
        spellCheck={false}
        autoComplete="off"
        data-1p-ignore
        data-lpignore="true"
        onFocus={() => line.current?.turn(true, 0)}
        onBlur={() => {
          line.current?.turn(false);
          onLeave?.();
        }}
        onChange={(event) => onValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          if (onEnter) onEnter();
          else event.currentTarget.blur();
        }}
      />
      <span ref={host} className="dots" aria-hidden />
    </span>
  );
}
