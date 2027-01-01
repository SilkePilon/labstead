import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { still } from '../dither/engine';

const TIME = 340;
export function Fold({ open, children }: { open: boolean; children: ReactNode }) {
  const foot = useRef<HTMLElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [kept, setKept] = useState(open);
  if (open && !kept) setKept(true);

  useLayoutEffect(() => {
    const { style } = foot.current!.closest<HTMLElement>('.sheet')!;
    const read = () => style.setProperty('--fold', `${open ? inner.current!.offsetHeight : 0}px`);
    read();
    if (open) {
      const watch = new ResizeObserver(read);
      watch.observe(inner.current!);
      return () => watch.disconnect();
    }
    const timer = setTimeout(() => setKept(false), still() ? 0 : TIME);
    return () => clearTimeout(timer);
  }, [open]);
  useLayoutEffect(() => {
    const { style } = foot.current!.closest<HTMLElement>('.sheet')!;
    const frame = requestAnimationFrame(() => foot.current?.setAttribute('data-moves', ''));
    return () => {
      cancelAnimationFrame(frame);
      style.setProperty('--fold', '0px');
    };
  }, []);

  return (
    <footer ref={foot} className="view-foot fold" inert={!open}>
      {kept && <div ref={inner}>{children}</div>}
    </footer>
  );
}
