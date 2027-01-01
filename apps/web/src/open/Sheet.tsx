import * as Dialog from '@radix-ui/react-dialog';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '../components/arc/button/button';
import { still } from '../dither/engine';
import { closeView, type Open, onDrawn, popView, ui, useUi } from '../state/ui';
import { Boundary } from '../ui/boundary';
import { Icon } from '../ui/icon';
import { grow, shrink, sourceOf } from './morph';
import { fitSheet, goalOf, keepTop } from './room';
import { isLoaded, loadView, viewOf } from './views';

let pointed = false;
addEventListener('pointerdown', () => (pointed = true), true);
addEventListener(
  'keydown',
  (event) => {
    if (event.key === 'Escape') return;
    pointed = false;
    delete document.documentElement.dataset.quiet;
  },
  true,
);

function Stage({
  from,
  closing,
  turn,
  children,
}: {
  from: string | null;
  closing: boolean;
  turn: number;
  children: ReactNode;
}) {
  const view = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const left = useRef(true);
  const parts = () => ({ sheet: view.current!.parentElement!, view: view.current!, ghost: ghost.current!, from });

  useLayoutEffect(() => {
    const { sheet } = parts();
    sheet.style.setProperty('--stand', `${goalOf(sheet)}px`);
    keepTop(sheet, true);
    sheet.removeAttribute('data-left');
    if (left.current && !still()) grow(parts());
    left.current = false;
    return () => {
      const source = sourceOf(from);
      if (source) source.style.visibility = '';
    };
  }, [turn]);
  useLayoutEffect(() => {
    if (!closing) return;
    left.current = true;
    parts().sheet.setAttribute('data-left', '');
    const done = () => ui.set(({ open }) => (open?.closing ? { open: null } : {}));
    if (!still()) return shrink(parts(), document.querySelector('.veil'), done);
    done();
  }, [closing]);

  return (
    <>
      <div ref={view} className="stage">
        {children}
      </div>
      <div ref={ghost} className="ghost" aria-hidden inert />
    </>
  );
}

function useLoaded(): Open | null {
  const wanted = useUi((now) => now.open);
  const [shown, setShown] = useState<Open | null>(null);
  useLayoutEffect(() => {
    const view = wanted?.trail.at(-1);
    if (!view || isLoaded(view)) return setShown(wanted);
    const show = () => ui.get().open === wanted && setShown(wanted);
    loadView(view).then(show, show);
  }, [wanted]);
  return shown;
}

const Broken = ({ again }: { again: () => void }) => (
  <Frame lead={<Icon name="alert" size={18} />} title="Not available" note="This window could not be opened">
    <p className="none">
      <Button size="sm" variant="secondary" onClick={again}>
        Retry
      </Button>
    </p>
  </Frame>
);

export function Sheet() {
  const open = useLoaded();
  useLayoutEffect(() => onDrawn(open), [open]);
  const node = useRef<HTMLDivElement>(null);
  const view = open?.trail.at(-1);
  const from = useRef<string | null>(null);
  if (open) from.current = open.from;

  const entry = view && viewOf(view);
  return (
    <Dialog.Root open={Boolean(open)} onOpenChange={(next) => !next && closeView()}>
      <Dialog.Portal>
        <Dialog.Overlay className="veil" />
        <Dialog.Content
          ref={node}
          className={`sheet sheet-${entry?.sheet ?? view?.name ?? ''}`}
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            node.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const source = sourceOf(from.current);
            if (pointed) document.documentElement.dataset.quiet = '';
            (source?.querySelector<HTMLElement>(':scope > .inside > .cover') ?? source)?.focus({ preventScroll: true });
          }}
          onEscapeKeyDown={(e) => {
            const typing = document.activeElement;
            if (typing instanceof HTMLInputElement && typing.value && typing.closest('.find'))
              return e.preventDefault();
            if ((open?.trail.length ?? 0) > 1) {
              e.preventDefault();
              popView();
            }
          }}
        >
          {open && view && entry && (
            <Stage from={open.from} closing={Boolean(open.closing)} turn={open.turn}>
              <Boundary
                key={`${open.turn} ${open.trail.length} ${view.name} ${view.id ?? ''}`}
                name={view.name}
                failed={(again) => <Broken again={again} />}
              >
                <entry.Body {...view} />
              </Boundary>
            </Stage>
          )}
          <span className="goal" aria-hidden />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Frame({
  lead,
  title,
  note,
  actions,
  bar,
  children,
  foot,
  fold,
  className,
  loading = false,
}: {
  lead: ReactNode;
  title: string;
  note?: ReactNode;
  actions?: ReactNode;
  bar?: ReactNode;
  children: ReactNode;
  foot?: ReactNode;
  fold?: ReactNode;
  loading?: boolean;
  className?: string;
}) {
  const deep = useUi(({ open }) => (open?.trail.length ?? 0) > 1);
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => fitSheet(body.current!, loading), [loading, className, Boolean(bar)]);
  return (
    <div className={`view${deep ? ' deep' : ''}`}>
      <header className="view-head">
        {deep && (
          <Button variant="ghost" size="sm" iconOnly aria-label="Back" onClick={popView}>
            <Icon name="back" size={18} />
          </Button>
        )}
        <span className="view-lead">{lead}</span>
        <div className="view-title">
          <Dialog.Title className="cut">{title}</Dialog.Title>
          {note && <p className="cut">{note}</p>}
        </div>
        <div className="view-actions">{actions}</div>
        <Button variant="ghost" size="sm" iconOnly aria-label="Close" onClick={closeView}>
          <Icon name="close" size={18} />
        </Button>
      </header>
      {bar && <div className="view-bar">{bar}</div>}
      <div ref={body} className={`view-body${className ? ` ${className}` : ''}`} aria-busy={loading || undefined}>
        {children}
      </div>
      {foot && <footer className="view-foot">{foot}</footer>}
      {fold}
    </div>
  );
}
