import * as Menu from '@radix-ui/react-dropdown-menu';
import { useState } from 'react';
import { DAY, HOUR, MINUTE, useFormat } from '../format';
import { useSettings } from '../live/hooks';
import { serverNow } from '../live/time';
import { Icon } from '../ui/icon';
import { MoreItem, MoreRule } from '../ui/more';
import { fromWall, toWall } from './words';

export type When = 'window' | 'idle' | number;
export function Times({
  quiet,
  night,
  idle,
  onPick,
  onOwn,
}: {
  quiet?: number;
  night: string;
  idle: boolean;
  onPick: (when: When) => void;
  onOwn: () => void;
}) {
  const format = useFormat();
  const now = serverNow();
  const soon = quiet !== undefined && quiet > now ? quiet : undefined;
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <button type="button" className="act up-times" aria-label="More times">
          <Icon name="clock" size={17} />
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          className="menu"
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <MoreItem icon="clock" label="In 1 hour" note={format.clock(now + HOUR)} run={() => onPick(now + HOUR)} />
          {soon && <MoreItem icon="moon" label="Fewest requests" note={format.clock(soon)} run={() => onPick(soon)} />}
          <MoreItem icon="calendar" label="Install window" note={night} run={() => onPick('window')} />
          {idle && <MoreItem icon="pause" label="On idle" run={() => onPick('idle')} />}
          <MoreRule />
          <MoreItem icon="pencil" label="Choose a time…" run={onOwn} />
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function OwnTime({ onPick, onClose }: { onPick: (when: number) => void; onClose: () => void }) {
  const { timeZone } = useSettings().units;
  const now = serverNow();
  const [text, setText] = useState(() => toWall(Math.ceil((now + HOUR) / HOUR) * HOUR, timeZone));
  const time = text ? fromWall(text, timeZone) : Number.NaN;
  const good = time > now - MINUTE && time < now + 60 * DAY;
  return (
    <form
      className="up-own-time"
      onSubmit={(event) => {
        event.preventDefault();
        if (good) onPick(time);
      }}
    >
      <input
        type="datetime-local"
        aria-label="Install at"
        value={text}
        min={toWall(now, timeZone)}
        max={toWall(now + 60 * DAY, timeZone)}
        onChange={(event) => setText(event.target.value)}
        autoFocus
      />
      <button type="submit" className="act main" disabled={!good}>
        Schedule
      </button>
      <button type="button" className="up-quiet" onClick={onClose}>
        Cancel
      </button>
    </form>
  );
}
