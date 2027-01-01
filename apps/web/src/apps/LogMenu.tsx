import { shortNames } from '@labstead/protocol/reading';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { useMemo } from 'react';
import { Icon } from '../ui/icon';
import type { Line, LogFilter } from './log-line';

const levels = [
  { value: 'all', label: 'All levels', short: '' },
  { value: 'warn', label: 'Warnings and errors', short: 'Warnings' },
  { value: 'error', label: 'Errors', short: 'Errors' },
];
export function LogMenu({
  lines,
  filter,
  onFilter,
}: {
  lines: readonly Line[];
  filter: LogFilter;
  onFilter: (next: LogFilter) => void;
}) {
  const parts = useMemo(() => [...new Set(lines.flatMap(({ from }) => from ?? []))].sort(), [lines]);
  const hidden = filter.without?.length ?? 0;
  const names = useMemo(() => shortNames(parts), [parts]);
  const label = filter.like
    ? 'Similar lines'
    : ((filter.from && names.get(filter.from)) ??
      (filter.level
        ? levels.find(({ value }) => value === filter.level)!.short
        : hidden
          ? `${hidden} hidden`
          : undefined));
  const row = (value: string, label: string, chosen: boolean) => (
    <Menu.RadioItem key={value} className="menu-item" value={value} onSelect={(event) => event.preventDefault()}>
      <span className="cut">{label}</span> <span className="state">{chosen && <Icon name="check" />}</span>
    </Menu.RadioItem>
  );
  const check = (text: string, on: boolean, run: (on: boolean) => void) => (
    <Menu.CheckboxItem
      className="menu-item"
      checked={on}
      onCheckedChange={run}
      onSelect={(event) => event.preventDefault()}
    >
      <span className="cut">{text}</span> <span className="state">{on && <Icon name="check" />}</span>
    </Menu.CheckboxItem>
  );
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <button type="button" className="logs-filter" data-on={label ? true : undefined} aria-label="Filter">
          <Icon name="filter" size={15} weight={1.9} />
          {label && <span className="cut">{label}</span>}
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="menu" side="bottom" align="end" sideOffset={8} collisionPadding={12}>
          <Menu.RadioGroup
            value={filter.level ?? 'all'}
            onValueChange={(level) => onFilter({ ...filter, level: level === 'all' ? undefined : (level as 'warn') })}
            aria-label="Level"
          >
            {levels.map(({ value, label }) => row(value, label, (filter.level ?? 'all') === value))}
          </Menu.RadioGroup>
          {parts.length > 1 && (
            <>
              <Menu.Separator className="menu-rule" />
              <Menu.RadioGroup
                value={filter.from ?? ''}
                onValueChange={(from) => onFilter({ ...filter, from: from || undefined })}
                aria-label="Part"
              >
                {row('', 'All parts', !filter.from)}
                {parts.map((part) => row(part, names.get(part) ?? part, filter.from === part))}
              </Menu.RadioGroup>
            </>
          )}
          <Menu.Separator className="menu-rule" />
          {check('Group repeated lines', !filter.loose, (on) => onFilter({ ...filter, loose: !on || undefined }))}
          {check('Raw text', Boolean(filter.raw), (on) => onFilter({ ...filter, raw: on || undefined }))}
          {(filter.like || hidden > 0) && (
            <>
              <Menu.Separator className="menu-rule" />
              <Menu.Item
                className="menu-item"
                onSelect={() => onFilter({ ...filter, like: undefined, without: undefined })}
              >
                {filter.like ? 'Show other lines' : 'Show hidden lines'}
              </Menu.Item>
            </>
          )}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
