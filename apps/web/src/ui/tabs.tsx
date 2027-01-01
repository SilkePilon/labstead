import { type KeyboardEvent, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { hex } from '../dither/engine';
import { footlight } from '../dither/footlight';
import { useTint } from '../state/look';
import { Icon } from './icon';
import { LitIcon } from './lit';
import { type Turn, useWheel } from './wheel';
import { Written } from './written';

export interface Choice {
  value: string;
  label: string;
  face?: ReactNode;
  tone?: string;
  off?: boolean;
}

export function Tabs({
  label,
  options,
  value,
  onValueChange,
  size = 'md',
  fill = false,
  quiet = false,
  wheel,
  className,
}: {
  label: string;
  options: Choice[];
  value: string;
  onValueChange: (value: string) => void;
  size?: 'sm' | 'md' | 'bottom';
  fill?: boolean;
  quiet?: boolean;
  wheel?: 'up' | 'down';
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const light = useRef<ReturnType<typeof footlight> | null>(null);
  const tint = useTint();
  const at = options.findIndex((o) => o.value === value);
  const tone = options[at]?.tone ?? tint;
  useWheel(
    box,
    wheel &&
      ((steps) => {
        const next = options[at + (wheel === 'up' ? steps : -steps)];
        if (next && !next.off) onValueChange(next.value);
      }),
    { pause: wheel === 'up' ? 90 : 170 },
  );

  const aim = (snap: boolean) => {
    const button = at < 0 ? null : (row.current?.children[at] as HTMLElement | undefined);
    if (!button) return light.current?.move(null, snap);
    const range = document.createRange();
    range.selectNodeContents(button);
    const word = range.getBoundingClientRect();
    const start = row.current!.getBoundingClientRect().left;
    light.current?.move({ left: word.left - start, right: word.right - start, power: 1 }, snap);
  };
  const latest = useRef(aim);
  latest.current = aim;

  useLayoutEffect(() => {
    const lamp = footlight(host.current!, hex(tone), quiet ? 0 : 1, size === 'bottom' ? 10 : undefined);
    light.current = lamp;
    const node = box.current!;
    const edges = () => {
      node.toggleAttribute('data-start', node.scrollLeft > 4);
      node.toggleAttribute('data-end', node.scrollWidth - node.clientWidth - node.scrollLeft > 4);
    };
    const watch = new ResizeObserver(() => {
      edges();
      latest.current(true);
    });
    watch.observe(row.current!);
    watch.observe(node);
    node.addEventListener('scroll', edges, { passive: true });
    return () => {
      watch.disconnect();
      node.removeEventListener('scroll', edges);
      lamp.stop();
    };
  }, []);

  const names = options.map((o) => o.value + o.label).join();
  useLayoutEffect(() => {
    light.current?.tone(hex(tone));
    latest.current(false);
    const node = box.current!;
    const button = row.current!.children[at] as HTMLElement | undefined;
    if (at < 0 || !button || node.scrollWidth <= node.clientWidth) return;
    const room = 30;
    const left = button.offsetLeft - room;
    const right = button.offsetLeft + button.offsetWidth + room - node.clientWidth;
    if (node.scrollLeft > left) node.scrollTo({ left, behavior: 'smooth' });
    else if (node.scrollLeft < right) node.scrollTo({ left: right, behavior: 'smooth' });
  }, [value, tone, names]);

  const keys = (event: KeyboardEvent) => {
    const last = options.length - 1;
    const to = {
      ArrowRight: at === last ? 0 : at + 1,
      ArrowDown: at === last ? 0 : at + 1,
      ArrowLeft: at <= 0 ? last : at - 1,
      ArrowUp: at <= 0 ? last : at - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (to === undefined || options[to]!.off) return;
    event.preventDefault();
    onValueChange(options[to]!.value);
    (row.current!.children[to] as HTMLElement).focus({ preventScroll: true });
  };

  return (
    <div
      ref={box}
      className={`tabs ${size}${fill ? ' fill' : ''}${className ? ` ${className}` : ''}`}
      role="group"
      aria-label={label}
    >
      <div ref={row} className="tabs-row" onKeyDown={keys}>
        {options.map((o, i) => (
          <button
            key={o.value}
            type="button"
            data-value={o.value}
            aria-pressed={i === at}
            aria-label={o.face ? o.label : undefined}
            disabled={o.off}
            tabIndex={i === Math.max(0, at) ? 0 : -1}
            onClick={() => onValueChange(o.value)}
          >
            {o.face ?? o.label}
          </button>
        ))}
        <div ref={host} className="light" aria-hidden />
      </div>
    </div>
  );
}

export function Field({
  label,
  value,
  onValueChange,
  onEnter,
  type = 'text',
  big = false,
  focus = false,
  complete = 'off',
  onTurn,
  children,
}: {
  complete?: string;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  onEnter?: () => void;
  type?: 'text' | 'password';
  big?: boolean;
  focus?: boolean;
  onTurn?: Turn;
  children?: ReactNode;
}) {
  const [on, setOn] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLLabelElement>(null);
  useWheel(field, onTurn);
  useLayoutEffect(() => {
    if (focus && matchMedia('(pointer: fine)').matches) input.current?.focus({ preventScroll: true });
  }, []);
  return (
    <label ref={field} className={`field${big ? ' big-field' : ''}`}>
      <input
        ref={input}
        type={type}
        aria-label={label}
        placeholder={label}
        value={value}
        spellCheck={false}
        autoComplete={complete}
        data-1p-ignore={complete === 'off' || undefined}
        data-lpignore={complete === 'off' ? 'true' : undefined}
        onFocus={() => setOn(true)}
        onBlur={() => setOn(false)}
        onChange={(e) => onValueChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !onEnter) return;
          e.preventDefault();
          e.stopPropagation();
          onEnter();
        }}
      />
      {children}
      <Written field={input} text={(type === 'password' ? '•'.repeat(value.length) : value) || label} on={on} />
    </label>
  );
}

export function Find({
  label,
  value,
  onValueChange,
  note,
  card,
}: {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  note?: ReactNode;
  card?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [on, setOn] = useState(false);

  return (
    <label className={`find${value ? ' used' : ''}`}>
      {card ? <LitIcon icon="search" on={Boolean(value)} /> : <Icon name="search" size={15} weight={1.9} />}
      <input
        ref={input}
        aria-label={label}
        placeholder={label}
        value={value}
        spellCheck={false}
        onFocus={() => setOn(true)}
        onBlur={() => setOn(false)}
        onChange={(e) => onValueChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !value) return;
          e.preventDefault();
          e.stopPropagation();
          onValueChange('');
        }}
      />
      {value && note && <span className="find-note tab">{note}</span>}
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            onValueChange('');
            input.current?.focus();
          }}
        >
          <Icon name="close" size={14} weight={2} />
        </button>
      )}
      <Written field={input} text={value || label} on={on} />
    </label>
  );
}
