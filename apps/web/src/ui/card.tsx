import { type ReactNode, useRef } from 'react';
import { Tooltip } from '../components/arc/tooltip/tooltip';
import { Face } from '../widgets/parts';
import type { IconName } from './icon';
import { Light, useGlow } from './light';
import { Tabs } from './tabs';
import { along, type Turn, useWheel } from './wheel';

export function Card({
  icon,
  title,
  aside,
  area,
  onTurn,
  onLeave,
  children,
}: {
  icon: IconName;
  title: string;
  aside?: ReactNode;
  area?: 'wide' | 'broad' | 'tall';
  onTurn?: Turn;
  onLeave?: () => void;
  children: ReactNode;
}) {
  const card = useRef<HTMLElement>(null);
  useWheel(card, onTurn, area === 'tall' ? { press: true } : { pause: 90 });
  return (
    <section ref={card} className={`set-card${area ? ` ${area}` : ''}`} aria-label={title} onPointerLeave={onLeave}>
      <Face icon={icon} title={title} aside={aside}>
        {children}
      </Face>
    </section>
  );
}

const fromBelow = (_: number, v: number) => 0.06 + 0.62 * v * v;
export const useSquareGlow = () => useGlow(fromBelow);
export function Square({
  on,
  label,
  note,
  off,
  children,
  onPick,
}: {
  on: boolean;
  label: string;
  note?: string;
  off?: boolean;
  children: ReactNode;
  onPick: () => void;
}) {
  const look = useSquareGlow();
  return (
    <span className="set-pick">
      <Tooltip content={off && note ? note : label}>
        <button
          type="button"
          className="set-square"
          aria-pressed={on}
          aria-label={label}
          aria-disabled={off}
          onClick={() => !off && onPick()}
        >
          <Light on={on} look={look} />
          <span className="set-mark">{children}</span>
        </button>
      </Tooltip>
    </span>
  );
}

export type Options = [value: number, label: string][];
export const Words = ({
  label,
  options,
  value,
  onPick,
  off,
}: {
  label: string;
  options: Options;
  value: number;
  onPick: (value: number) => void;
  off?: boolean;
}) => (
  <div className="set-words" inert={off}>
    <Tabs
      size="sm"
      fill
      label={label}
      options={options.map(([v, name]) => ({ value: String(v), label: name }))}
      value={String(value)}
      onValueChange={(v) => onPick(Number(v))}
    />
  </div>
);
export const pickTurn = (options: Options, value: number, onPick: (value: number) => void) => (steps: number) => {
  const next = along(
    options.map(([v]) => v),
    value,
    steps,
  );
  if (next !== value) onPick(next);
};
export const withOwn = (options: Options, value: number, label: string): Options => {
  if (options.some(([v]) => v === value)) return options;
  const last = options.at(-1)![0] === 0 ? options.at(-1)! : undefined;
  const rest = last ? options.slice(0, -1) : options;
  return [...[...rest, [value, label] as [number, string]].sort((a, b) => a[0] - b[0]), ...(last ? [last] : [])];
};
