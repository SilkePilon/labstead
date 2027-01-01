import * as Menu from '@radix-ui/react-dropdown-menu';
import { Icon } from '../../ui/icon';

export interface Choice {
  id: string;
  name: string;
  count: number;
}
export interface Group {
  label: string;
  every: string;
  value: string | undefined;
  list: Choice[];
  onPick: (id: string | undefined) => void;
}
export function Filter({ groups }: { groups: Group[] }) {
  const on = groups.flatMap(({ value, list }) => (value ? (list.find(({ id }) => id === value)?.name ?? value) : []));
  const label = on.join(', ');
  const row = (value: string, name: string, count: number | undefined, chosen: boolean) => (
    <Menu.RadioItem key={value} className="menu-item" value={value} onSelect={(event) => event.preventDefault()}>
      <span className="cut">{name}</span> <span className="state tab">{chosen ? <Icon name="check" /> : count}</span>
    </Menu.RadioItem>
  );
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <button
          type="button"
          className="logs-filter"
          data-on={on.length > 0 || undefined}
          aria-label={label ? `Filter: ${label}` : 'Filter'}
        >
          <Icon name="filter" size={15} weight={1.9} />
          {label && <span className="cut">{label}</span>}
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="menu git-filter" side="bottom" align="end" sideOffset={8} collisionPadding={12}>
          {groups
            .filter(({ list }) => list.length > 1)
            .map(({ label: name, every, value, list, onPick }, i) => (
              <div key={name}>
                {i > 0 && <Menu.Separator className="menu-rule" />}
                <Menu.RadioGroup
                  value={value ?? ''}
                  onValueChange={(next) => onPick(next || undefined)}
                  aria-label={name}
                >
                  {row('', every, undefined, !value)}
                  {list.map((one) => row(one.id, one.name, one.count, value === one.id))}
                </Menu.RadioGroup>
              </div>
            ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
