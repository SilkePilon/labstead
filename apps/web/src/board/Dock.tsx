import { AnimatePresence, motion } from 'motion/react';
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '../components/arc/button/button';
import { Tooltip } from '../components/arc/tooltip/tooltip';
import { useMay } from '../live/hooks';
import { iconOf } from '../state/boards';
import { forgetPast, showPage, undo, useBoards, usePast } from '../state/pages';
import { calm, openView, type Panel, ui, useUi } from '../state/ui';
import { Icon, type IconName } from '../ui/icon';
import { later } from '../ui/later';
import { Tabs } from '../ui/tabs';
import { startEditing } from './Board';
import { Me } from './Me';

const ROW = 64;
const EDGE = 16;
const spring = { type: 'spring', visualDuration: 0.34, bounce: 0 } as const;
const face = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -10, transition: { duration: 0.1 } },
  transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] as const },
};
const Panels = later<{ panel: Panel | 'widget'; selected: string | null }>(() => import('./panels'));

const parts: [value: Panel, label: string, icon: IconName][] = [
  ['add', 'Add widget', 'plus'],
  ['ground', 'Background', 'paint'],
  ['page', 'Page', 'note'],
];
export const named = (icon: IconName, label: string) => (
  <span className="page-tab">
    <Icon name={icon} size={20} weight={1.6} />
    <span>{label}</span>
  </span>
);

const whole = (node: HTMLElement) => node.offsetWidth;
const rowWidth = (node: HTMLElement) => {
  const [tabs, end] = [...node.children] as HTMLElement[];
  return (tabs!.firstElementChild as HTMLElement).offsetWidth + end!.offsetWidth - 20;
};

function useSize<T extends HTMLElement>(width: (node: T) => number) {
  const [node, setNode] = useState<T | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const ref = useCallback((next: T | null) => {
    if (next) setNode(next);
  }, []);
  useLayoutEffect(() => {
    if (!node) return;
    const read = () => {
      const next = { w: width(node), h: node.offsetHeight };
      if (next.h) setSize((old) => (old.w === next.w && old.h === next.h ? old : next));
    };
    read();
    const watch = new ResizeObserver(read);
    for (const part of [node, ...node.children, ...(node.firstElementChild?.children ?? [])]) watch.observe(part);
    return () => watch.disconnect();
  }, [node]);
  return [ref, size] as const;
}

let lastWidth = 0;
export function DockFrame({
  name,
  label,
  away,
  panel,
  panelKey,
  children,
}: {
  name: string;
  label: string;
  away?: boolean;
  panel?: ReactNode;
  panelKey?: string | null;
  children: ReactNode;
}) {
  const [inner, box] = useSize<HTMLDivElement>(whole);
  const [row, natural] = useSize<HTMLDivElement>(rowWidth);
  const settled = useRef(false);
  const height = panel ? box.h : 0;

  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--dock', `${ROW + height}px`);
  }, [height]);
  const width = Math.max(natural.w, panel ? box.w : 0) || lastWidth;
  useEffect(() => {
    settled.current = width > 0;
    lastWidth = width;
  }, [width]);
  const { selected } = ui.get();
  useEffect(() => {
    if (!panel || !selected || panelKey !== selected || !height) return;
    const began = performance.now();
    let frame = 0;
    const step = () => {
      const tile = document.querySelector(`[data-widget="${CSS.escape(selected)}"]`)?.getBoundingClientRect();
      if (!tile) return;
      const over = Math.min(tile.bottom - (innerHeight - ROW - height - EDGE - 14), tile.top - 14);
      if (over > 0.5) scrollBy(0, Math.max(1, over * 0.22));
      if (performance.now() - began < 620) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [panelKey, selected, height]);

  return (
    <motion.nav
      className={`dock${panel ? ' open' : ''}${away ? ' away' : ''}`}
      aria-label={label}
      inert={away}
      initial={false}
      animate={{ width }}
      transition={settled.current ? spring : { duration: 0 }}
    >
      <motion.div className="dock-panel" initial={false} animate={{ height }} transition={spring}>
        <AnimatePresence mode="popLayout" initial={false}>
          {panel && (
            <motion.div
              key={panelKey}
              ref={inner}
              className="dock-inner"
              style={{ minWidth: natural.w }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: 0.22, delay: 0.05 } }}
              exit={{ opacity: 0, transition: { duration: 0.16 } }}
            >
              {panel}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
      <div className="dock-row">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div key={name} className="dock-face" {...face}>
            <div ref={row} className="dock-measure">
              {children}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </motion.nav>
  );
}

export function Dock() {
  const editing = useUi((now) => now.editing);
  const boards = useBoards();
  const board = useUi((now) => now.page);
  const selected = useUi((now) => now.selected);
  const chosen = useUi((now) => now.panel);
  const past = usePast();
  const may = useMay('pages');
  const [ready, setReady] = useState(Panels.ready());
  useEffect(() => {
    if (editing && !ready) void Panels.load().then(() => setReady(true));
  }, [editing, ready]);
  const panel = !editing || !ready ? null : (chosen ?? (selected ? 'widget' : null));

  return (
    <DockFrame
      name={editing ? 'edit' : 'view'}
      label={editing ? 'Edit page' : 'Pages'}
      panel={panel && <Panels panel={panel} selected={selected} />}
      panelKey={panel === 'widget' ? selected : panel}
    >
      {editing ? (
        <Tabs
          size="bottom"
          label="Edit page"
          options={parts.map(([value, label, icon]) => ({ value, label, face: named(icon, label) }))}
          value={chosen ?? ''}
          onValueChange={(value) =>
            ui.set((now) => ({ panel: now.panel === value ? null : (value as Panel), selected: null }))
          }
        />
      ) : (
        <Tabs
          size="bottom"
          label="Pages"
          wheel="down"
          options={boards.map((one) => ({ value: one.id, label: one.name, face: named(iconOf(one), one.name) }))}
          value={board ?? ''}
          onValueChange={showPage}
        />
      )}
      <div className="dock-end">
        {editing ? (
          <>
            <Tooltip content="Undo">
              <button type="button" className="app-card" aria-label="Undo" disabled={!past} onClick={undo}>
                <Icon name="undo" size={20} />
              </button>
            </Tooltip>
            <Button
              onClick={() => {
                forgetPast();
                ui.set(calm);
              }}
            >
              Done
            </Button>
          </>
        ) : (
          <>
            <Tooltip content="Search">
              <button
                type="button"
                className="app-card"
                data-from="search"
                aria-label="Search"
                onClick={() => openView({ name: 'search' }, 'search')}
              >
                <Icon name="search" size={20} />
              </button>
            </Tooltip>
            {may && (
              <Tooltip content="Edit page">
                <button
                  type="button"
                  className="app-card wide-only"
                  aria-label="Edit page"
                  onClick={() => startEditing()}
                >
                  <Icon name="arrange" size={20} />
                </button>
              </Tooltip>
            )}
            <Me />
          </>
        )}
      </div>
    </DockFrame>
  );
}
