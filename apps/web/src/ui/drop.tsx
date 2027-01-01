import { type KeyboardEvent, type PointerEvent, Suspense, useEffect, useState } from 'react';
import type { DropdownMenuProps } from '../components/arc/dropdown-menu/dropdown-menu';
import { DropdownTrigger } from '../components/arc/dropdown-menu/trigger';
import { later, whenIdle } from './later';

const Menu = later<DropdownMenuProps>(() => import('../components/arc/dropdown-menu/dropdown-menu'));
const opening: ReadonlySet<string> = new Set(['Enter', ' ', 'ArrowDown']);

export function useOpened(load: () => Promise<void>) {
  const [opened, setOpened] = useState(false);
  useEffect(() => whenIdle(() => void load().catch(() => {})), []);
  const closed = {
    'aria-haspopup': 'menu' as const,
    'aria-expanded': false,
    onPointerDown: (event: PointerEvent) =>
      event.pointerType === 'mouse' && event.button === 0 && !event.ctrlKey && setOpened(true),
    onClick: () => setOpened(true),
    onKeyDown(event: KeyboardEvent) {
      if (!opening.has(event.key)) return;
      event.preventDefault();
      setOpened(true);
    },
  };
  return { opened, closed };
}

export function Drop(props: DropdownMenuProps) {
  const { opened, closed } = useOpened(Menu.load);
  const trigger = <DropdownTrigger label={props.label} icon={props.icon} {...closed} />;
  if (!opened) return trigger;
  return (
    <Suspense fallback={trigger}>
      <Menu {...props} defaultOpen />
    </Suspense>
  );
}
