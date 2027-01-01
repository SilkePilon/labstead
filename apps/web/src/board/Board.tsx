import { LayoutGroup, motion, useReducedMotion } from 'motion/react';
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointer,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { ContextMenu, type ContextMenuItem } from '../components/arc/context-menu/context-menu';
import { useLost, useMay } from '../live/hooks';
import { type Placed, type Size, spanOf } from '../state/boards';
import { changeBoard, currentWidgets, firstPage, forgetPast, remember, usePage } from '../state/pages';
import { openView, type Panel, ui, useUi } from '../state/ui';
import { Icon } from '../ui/icon';
import { isOffered } from '../widgets/offer';
import { widgetOf } from '../widgets/registry';
import { Inside } from './Inside';
import { GAP, nearest, nearestSize, pack, ROW } from './pack';

const closest = (size: Size, sizes: Size[]) => {
  const [w, h] = spanOf(size);
  const far = (s: Size) => Math.abs(spanOf(s)[0] - w) + Math.abs(spanOf(s)[1] - h) * 1.5;
  return sizes.reduce((a, b) => (far(b) < far(a) ? b : a));
};
const layout = { type: 'spring', visualDuration: 0.34, bounce: 0 } as const;

interface Lift {
  widget: Placed;
  grabX: number;
  grabY: number;
  width: number;
  height: number;
  x: number;
  y: number;
  fresh: boolean;
}
type Start = (
  widget: Placed,
  event: { clientX: number; clientY: number },
  box: { left: number; top: number; width: number; height: number },
  fresh: boolean,
) => void;
let startLift: Start = () => {};
export const liftFromShelf: Start = (...args) => startLift(...args);

export function openWidget(widget: Placed) {
  const kind = widgetOf(widget.kind, widget.source);
  if (kind) openView(kind.view(widget.source), widget.id);
}
export const startEditing = (panel: Panel | null = null) => {
  firstPage();
  forgetPast();
  ui.set({ editing: true, panel });
};
export const removeWidget = (id: string) => {
  changeBoard((list) => list.filter((w) => w.id !== id));
  ui.set({ selected: null });
};

export function Board() {
  const { board, widgets: all, cols } = usePage();
  const widgets = useMemo(
    () =>
      all.map((widget) => {
        const { sizes } = widgetOf(widget.kind, widget.source)!;
        return sizes.includes(widget.size) ? widget : { ...widget, size: closest(widget.size, sizes) };
      }),
    [all],
  );
  const editing = useUi((now) => now.editing);
  const selected = useUi((now) => now.selected);
  const may = useMay('pages');
  const lost = useLost();
  const still = useReducedMotion();
  const grid = useRef<HTMLElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const liftRef = useRef<HTMLDivElement>(null);
  const [lift, setLift] = useState<Lift | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const { slots, rows } = useMemo(() => pack(widgets, cols), [widgets, cols]);

  startLift = (widget, event, box, fresh) => {
    remember();
    ui.set({ selected: null });
    const state: Lift = {
      widget,
      grabX: event.clientX - box.left,
      grabY: event.clientY - box.top,
      width: box.width,
      height: box.height,
      x: box.left,
      y: box.top,
      fresh,
    };
    ui.set({ panel: null });
    setLift(state);
    let last = { x: event.clientX, y: event.clientY };
    let frame = 0;
    const place = () => {
      const area = grid.current!.getBoundingClientRect();
      const cx = last.x - state.grabX + state.width / 2 - area.left;
      const cy = last.y - state.grabY + state.height / 2 - area.top;
      const every = currentWidgets();
      const list = every.filter((one) => isOffered(one.kind, one.source));
      const next = nearest(list, widget, cols, area.width, cx, cy);
      if (next.length !== list.length || next.some((w, i) => w.id !== list[i]!.id))
        changeBoard(() => [...next, ...every.filter((w) => !list.some((l) => l.id === w.id))], false);
    };
    const move = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY };
      if (liftRef.current)
        liftRef.current.style.transform = `translate(${e.clientX - state.grabX}px, ${e.clientY - state.grabY}px)`;
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          place();
        });
    };
    const roll = window.setInterval(() => {
      const edge = 90;
      const by = last.y < edge ? last.y - edge : last.y > innerHeight - edge ? last.y - innerHeight + edge : 0;
      if (by) scrollBy(0, by * 0.22);
    }, 16);
    const end = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      clearInterval(roll);
      cancelAnimationFrame(frame);
      document.body.classList.remove('dragging');
      const goal = slotRef.current?.getBoundingClientRect();
      const node = liftRef.current;
      const finish = () => {
        setLift(null);
      };
      if (!goal || !node || still) return finish();
      const run = node.animate(
        [{ transform: node.style.transform }, { transform: `translate(${goal.left}px, ${goal.top}px)` }],
        { duration: 280, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'forwards' },
      );
      node.classList.add('landing');
      run.onfinish = finish;
    };
    document.body.classList.add('dragging');
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    place();
  };

  useLayoutEffect(() => {
    if (lift && liftRef.current) liftRef.current.style.transform = `translate(${lift.x}px, ${lift.y}px)`;
  }, [lift]);

  const menu: ContextMenuItem[] = useMemo(() => {
    const widget = widgets.find((w) => w.id === target);
    const kind = widget && widgetOf(widget.kind, widget.source);
    const open = kind && {
      id: 'open',
      label: `Open ${kind.name}`,
      icon: <Icon name="out" />,
      onSelect: () => openWidget(widget),
    };
    if (!may) return open ? [open] : [];
    if (!open)
      return [
        {
          id: 'add',
          label: 'Add widget',
          icon: <Icon name="plus" />,
          onSelect: () => startEditing('add'),
        },
        { id: 'edit', label: 'Edit page', icon: <Icon name="arrange" />, onSelect: () => startEditing() },
      ];
    return [
      open,
      {
        id: 'edit',
        label: 'Edit widget',
        icon: <Icon name="sliders" />,
        onSelect: () => ui.set({ editing: true, panel: null, selected: widget.id }),
      },
      {
        id: 'remove',
        label: 'Remove',
        icon: <Icon name="minus" />,
        destructive: true,
        onSelect: () => removeWidget(widget.id),
      },
    ];
  }, [widgets, target, may]);

  const chosen = editing && !lift ? widgets.find((w) => w.id === selected) : undefined;

  return (
    <LayoutGroup id={board?.id}>
      <ContextMenu items={menu} label="Page menu">
        <section
          ref={grid}
          key={board?.id}
          data-lost={lost || undefined}
          className={`grid${editing ? ' editing' : ''}`}
          aria-label={board?.name}
          style={{
            width: cols > 2 ? cols * 161 - 10 : undefined,
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            gridAutoRows: ROW,
            gap: GAP,
            minHeight: rows * (ROW + GAP) - GAP,
          }}
          onContextMenuCapture={(e) =>
            setTarget((e.target as HTMLElement).closest<HTMLElement>('[data-widget]')?.dataset.widget ?? null)
          }
          onClick={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget) ui.set({ selected: null });
          }}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && e.stopPropagation()}
        >
          {widgets.map((widget, index) => {
            const slot = slots.get(widget.id)!;
            const place: CSSProperties = {
              gridColumn: `${slot.x + 1} / span ${slot.w}`,
              gridRow: `${slot.y + 1} / span ${slot.h}`,
            };
            if (lift?.widget.id === widget.id)
              return <div key={widget.id} ref={slotRef} className="slot" style={place} />;
            return (
              <Tile
                key={widget.id}
                widget={widget}
                shown={`${slot.w}x${slot.h}` as Size}
                place={place}
                index={index}
                cols={cols}
                editing={editing}
                chosen={chosen?.id === widget.id}
                grid={grid}
              />
            );
          })}
          {widgets.length === 0 && may && (
            <button type="button" className="empty" onClick={() => startEditing('add')}>
              <Icon name="plus" size={18} />
              Add widget
            </button>
          )}
        </section>
      </ContextMenu>
      {lift &&
        createPortal(
          <div ref={liftRef} className="tile lifted" style={{ width: lift.width, height: lift.height }}>
            <div className="skin" />
            <Inside widget={lift.widget} />
          </div>,
          document.body,
        )}
    </LayoutGroup>
  );
}

function Tile({
  widget,
  shown,
  place,
  index,
  cols,
  editing,
  chosen,
  grid,
}: {
  widget: Placed;
  shown: Size;
  place: CSSProperties;
  index: number;
  cols: number;
  editing: boolean;
  chosen: boolean;
  grid: React.RefObject<HTMLElement | null>;
}) {
  const kind = widgetOf(widget.kind, widget.source)!;
  const node = useRef<HTMLElement>(null);
  const fresh = useUi((now) => now.fresh === widget.id);
  const moved = useRef(false);

  useEffect(() => {
    if (!fresh) return;
    node.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const id = setTimeout(() => ui.set({ fresh: null }), 900);
    return () => clearTimeout(id);
  }, [fresh]);

  const press = (event: ReactPointer) => {
    if (!editing || event.button !== 0 || (event.target as HTMLElement).closest('.knob, .drop')) return;
    if (event.pointerType !== 'mouse') event.currentTarget.releasePointerCapture?.(event.pointerId);
    event.preventDefault();
    moved.current = false;
    const from = { x: event.clientX, y: event.clientY };
    const box = node.current!.getBoundingClientRect();
    const watch = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < 5) return;
      stop();
      moved.current = true;
      liftFromShelf(widget, { clientX: from.x, clientY: from.y }, box, false);
      dispatchEvent(new PointerEvent('pointermove', { clientX: e.clientX, clientY: e.clientY }));
    };
    const stop = () => {
      removeEventListener('pointermove', watch);
      removeEventListener('pointerup', stop);
      removeEventListener('pointercancel', stop);
    };
    addEventListener('pointermove', watch);
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
  };

  const size = (event: ReactPointer) => {
    moved.current = true;
    event.preventDefault();
    event.stopPropagation();
    remember();
    ui.set({ selected: null });
    const box = node.current!.getBoundingClientRect();
    const off = { x: box.right - event.clientX, y: box.bottom - event.clientY };
    document.body.classList.add('sizing');
    const move = (e: PointerEvent) => {
      const now = node.current!;
      const area = grid.current!.getBoundingClientRect();
      const next = nearestSize(
        kind.sizes,
        cols,
        area.width,
        e.clientX + off.x - (area.left + now.offsetLeft),
        e.clientY + off.y - (area.top + now.offsetTop),
      );
      const mine = currentWidgets().find((w) => w.id === widget.id);
      if (mine && mine.size !== next)
        changeBoard((list) => list.map((w) => (w.id === widget.id ? { ...w, size: next } : w)), false);
    };
    const end = () => {
      document.body.classList.remove('sizing');
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  };

  const keys = (event: KeyboardEvent) => {
    if (!editing || event.target !== event.currentTarget) return;
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (step && event.shiftKey) {
      event.preventDefault();
      const at = kind.sizes.indexOf(widget.size);
      const next = kind.sizes[Math.max(0, Math.min(kind.sizes.length - 1, at + step))]!;
      changeBoard((list) => list.map((w) => (w.id === widget.id ? { ...w, size: next } : w)));
    } else if (step) {
      event.preventDefault();
      changeBoard((list) => {
        const to = Math.max(0, Math.min(list.length - 1, index + step));
        const rest = list.filter((w) => w.id !== widget.id);
        return [...rest.slice(0, to), widget, ...rest.slice(to)];
      });
    } else if (event.key === 'Delete' || event.key === 'Backspace') removeWidget(widget.id);
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      ui.set({ selected: widget.id });
    }
  };

  return (
    <motion.article
      ref={node}
      layout="position"
      transition={layout}
      data-widget={widget.id}
      className={`tile${chosen ? ' chosen' : ''}${fresh ? ' fresh' : ''}`}
      style={{ ...place, ['--i' as string]: index }}
      tabIndex={editing ? 0 : undefined}
      aria-label={kind.name}
      onPointerDown={press}
      onKeyDown={keys}
      onClick={(event) => {
        if (editing) {
          if (!moved.current) ui.set({ panel: null, selected: chosen ? null : widget.id });
          return;
        }
        if (!(event.target as HTMLElement).closest('button:not(.cover), a, input, textarea, [role=switch]'))
          openWidget(widget);
      }}
    >
      <motion.div layout transition={layout} className="skin" style={{ borderRadius: 20 }} />
      <div className="inside" inert={editing}>
        <button type="button" className="cover" aria-label={`Open ${kind.name}`} />
        <Inside widget={{ ...widget, size: shown }} />
      </div>
      {editing && (
        <>
          <button
            type="button"
            className="drop"
            aria-label={`Remove ${kind.name}`}
            onClick={() => removeWidget(widget.id)}
          >
            <Icon name="minus" size={14} weight={2.4} />
          </button>
          {kind.sizes.length > 1 && (
            <span className="knob" onPointerDown={size} aria-hidden>
              <svg width="30" height="30" viewBox="0 0 30 30" fill="none">
                <path d="M24 7v1a16 16 0 0 1-16 16H7" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" />
              </svg>
            </span>
          )}
        </>
      )}
    </motion.article>
  );
}
