import * as Menu from '@radix-ui/react-dropdown-menu';
import type { ReactNode } from 'react';
import { MoreItem } from '../ui/more';
import { spans } from './mute';

export function MuteMenu({ children, onPick }: { children: ReactNode; onPick: (length: number) => void }) {
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>{children}</Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="menu" side="bottom" align="end" sideOffset={8} collisionPadding={12}>
          <Menu.Label className="menu-name">Mute for</Menu.Label>
          {spans.map(([label, length]) => (
            <MoreItem key={label} icon="mute" label={label} run={() => onPick(length)} />
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
