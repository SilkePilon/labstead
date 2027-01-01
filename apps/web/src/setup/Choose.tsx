import type { PluginEntry } from '@labstead/protocol';
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from 'react';
import { still } from '../dither/engine';
import { Icon, isIcon } from '../ui/icon';
import { Light, useGlow } from '../ui/light';
import { Logo } from '../ui/logo';

const rising = (_: number, v: number) => 0.04 + 0.66 * v ** 3;
export interface Option {
  id: string;
  name: string;
  logo?: string;
  icon?: string;
  note?: string;
}
export const optionOf = ({ id, name, logo, icon, what }: PluginEntry): Option => ({
  id,
  name,
  logo,
  icon,
  note: what,
});

export function turnRadio(event: KeyboardEvent<HTMLElement>) {
  const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
  const all = [...event.currentTarget.querySelectorAll<HTMLElement>('[role=radio]:not(:disabled)')];
  const at = all.indexOf(document.activeElement as HTMLElement);
  if (!by || at < 0) return;
  event.preventDefault();
  const next = all[(at + by + all.length) % all.length]!;
  next.focus();
  next.click();
}

function Row({ option, on, onPick }: { option: Option; on: boolean; onPick: () => void }) {
  const look = useGlow(rising);
  const { name, logo, icon, note } = option;
  return (
    <button type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} onClick={onPick}>
      <span className="mind-mark">
        <Light on={on} look={look} />
        {!logo && isIcon(icon) ? <Icon name={icon} size={20} /> : <Logo name={logo} label={name} size={24} />}
      </span>
      <span className="text">
        <b className="cut">{name}</b>
        {note && <span>{note}</span>}
      </span>
    </button>
  );
}

export function Choose({
  label,
  options,
  value,
  onPick,
  reveal,
  children,
}: {
  label: string;
  reveal?: boolean;
  options: Option[];
  value: string;
  onPick: (id: string) => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (reveal) box.current?.scrollIntoView({ block: 'center', behavior: still() ? 'auto' : 'smooth' });
  }, []);
  return (
    <section ref={box} className="card choose">
      <div className="choose-list" role="radiogroup" aria-label={label} onKeyDown={turnRadio}>
        {options.map((option) => (
          <Row key={option.id} option={option} on={option.id === value} onPick={() => onPick(option.id)} />
        ))}
      </div>
      <div key={value} className="choose-body">
        {children}
      </div>
    </section>
  );
}
