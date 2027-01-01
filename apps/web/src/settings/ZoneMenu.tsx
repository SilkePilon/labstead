import * as Popover from '@radix-ui/react-popover';
import { useMemo, useState } from 'react';
import { Icon } from '../ui/icon';
import { Find } from '../ui/tabs';

const MOST = 60;
const local = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export function ZoneMenu({ value, onPick }: { value: string; onPick: (zone: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const zones = useMemo(() => [...new Set([local(), value, 'UTC', ...Intl.supportedValuesOf('timeZone')])], [value]);
  const wanted = text.trim().toLowerCase().replaceAll(' ', '_');
  const found = zones.filter((zone) => zone.toLowerCase().includes(wanted)).slice(0, MOST);
  const pick = (zone: string) => {
    setOpen(false);
    if (zone !== value) onPick(zone);
  };
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setText('');
      }}
    >
      <Popover.Trigger asChild>
        <button type="button" className="act">
          Change time zone
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="menu zone-menu" side="bottom" align="end" sideOffset={8} collisionPadding={14}>
          <Find label="Search time zones" value={text} onValueChange={setText} />
          <div role="listbox" aria-label="Time zone" className="zone-list">
            {found.map((zone) => (
              <button
                key={zone}
                type="button"
                role="option"
                aria-selected={zone === value}
                className="menu-item"
                onClick={() => pick(zone)}
              >
                <span className="cut">{zone.replaceAll('_', ' ')}</span>
                <span className="state">
                  {zone === value ? <Icon name="check" size={15} /> : zone === local() ? 'This device' : ''}
                </span>
              </button>
            ))}
            {!found.length && <p className="none">No time zone for “{text}”</p>}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
