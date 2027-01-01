import type { ReactNode } from 'react';
import { Tabs } from '../ui/tabs';

export function Rule({
  name,
  note,
  locked,
  children,
}: {
  name: string;
  note?: ReactNode;
  locked?: boolean;
  children: ReactNode;
}) {
  return (
    <li data-locked={locked || undefined}>
      <span className="text">
        <b>{name}</b>
        {note && <span>{note}</span>}
      </span>
      {children}
    </li>
  );
}
export function Choose<T extends string>({
  name,
  note,
  value,
  options,
  wheel,
  off,
  onPick,
}: {
  name: string;
  note?: ReactNode;
  value: T;
  options: [T, string][];
  wheel?: 'up';
  off?: boolean;
  onPick: (value: T) => void;
}) {
  return (
    <Rule name={name} note={note}>
      <Tabs
        size="sm"
        label={name}
        wheel={off ? undefined : wheel}
        options={options.map(([id, label]) => ({ value: id, label, off: off && id !== value }))}
        value={value}
        onValueChange={(next) => next !== value && onPick(next as T)}
      />
    </Rule>
  );
}
