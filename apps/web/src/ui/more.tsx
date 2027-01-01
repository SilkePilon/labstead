import * as Menu from '@radix-ui/react-dropdown-menu';
import { useEffect, useState } from 'react';
import { Button } from '../components/arc/button/button';
import { useAction } from '../live/action';
import type { Offer } from '../live/kinds';
import { Icon, type IconName, isIcon } from './icon';

const SURE = 4000;
export function MoreItem({
  icon,
  label,
  note,
  disabled,
  run,
}: {
  icon: IconName;
  label: string;
  note?: string;
  disabled?: boolean;
  run: () => void;
}) {
  return (
    <Menu.Item className="menu-item" disabled={disabled} onSelect={run}>
      <Icon name={icon} /> <span className="cut">{label}</span> {note && <span className="state">{note}</span>}
    </Menu.Item>
  );
}
export function MoreAction({
  action,
  on,
  label = action.name,
  input,
}: {
  action: Offer;
  on: { kind: string; id: string; name: string };
  label?: string;
  input?: Record<string, unknown>;
}) {
  const work = useAction(action.id, on, input);
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const timer = setTimeout(() => setSure(false), SURE);
    return () => clearTimeout(timer);
  }, [sure]);
  const asks = Boolean(action.confirm || action.strong);
  const busy = work.phase === 'asking' || work.phase === 'busy' || work.phase === 'approval';
  return (
    <Menu.Item
      className={`menu-item${sure ? ' menu-sure' : ''}`}
      disabled={busy}
      onSelect={(event) => {
        if (asks && !sure) {
          event.preventDefault();
          return setSure(true);
        }
        work.run();
      }}
    >
      <Icon name={isIcon(action.icon) ? action.icon : 'forward'} />{' '}
      <span className="cut">{sure ? `${label} ${on.name}?` : label}</span>
      {busy ? <span className="state">Running</span> : sure ? <span className="state">Confirm</span> : null}
    </Menu.Item>
  );
}
export const MoreRule = () => <Menu.Separator className="menu-rule" />;

export function More({ label = 'More actions', children }: { label?: string; children: React.ReactNode }) {
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <Button size="sm" variant="secondary" iconOnly aria-label={label}>
          <Icon name="more" size={18} />
        </Button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          className="menu"
          side="bottom"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          {children}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
