import * as Menu from '@radix-ui/react-dropdown-menu';
import { useMemo } from 'react';
import { useItems } from '../live/hooks';
import { type ItemOf, kindOf } from '../live/kinds';
import { Icon } from '../ui/icon';

type App = ItemOf<'app'>;
export interface AppFilter {
  state?: App['state'];
  machine?: string;
}
export const filtersOn = ({ state, machine }: AppFilter) => Number(Boolean(state)) + Number(Boolean(machine));
export const passes = (app: App, { state, machine }: AppFilter) =>
  (!state || app.state === state) && (!machine || Boolean(app.machines?.includes(machine)));

const order: App['state'][] = ['running', 'starting', 'stopped', 'down'];
export function FilterMenu({
  apps,
  filter,
  onFilter,
}: {
  apps: readonly App[];
  filter: AppFilter;
  onFilter: (next: AppFilter) => void;
}) {
  const machines = useItems('machine').items;
  const counts = useMemo(() => {
    const states = new Map<string, number>();
    const places = new Map<string, number>();
    for (const app of apps) {
      states.set(app.state, (states.get(app.state) ?? 0) + 1);
      for (const id of app.machines ?? []) places.set(id, (places.get(id) ?? 0) + 1);
    }
    return { states, places };
  }, [apps]);
  const names = kindOf('app')?.fields.state?.states;
  const places = machines
    .filter(({ id }) => counts.places.has(id))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  const on = filtersOn(filter);
  const row = (value: string, label: string, count: number | undefined, chosen: boolean) => (
    <Menu.RadioItem key={value} className="menu-item" value={value} onSelect={(event) => event.preventDefault()}>
      <span className="cut">{label}</span> <span className="state tab">{chosen ? <Icon name="check" /> : count}</span>
    </Menu.RadioItem>
  );
  const label = [
    filter.state && names?.[filter.state]?.label,
    filter.machine && machines.find(({ id }) => id === filter.machine)?.name,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <button
          type="button"
          className="logs-filter"
          data-on={on > 0 || undefined}
          aria-label={label ? `Filter: ${label}` : 'Filter'}
        >
          <Icon name="filter" size={15} weight={1.9} />
          {label && <span className="cut">{label}</span>}
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="menu" side="bottom" align="end" sideOffset={8} collisionPadding={12}>
          <Menu.RadioGroup
            value={filter.state ?? ''}
            onValueChange={(state) => onFilter({ ...filter, state: (state || undefined) as App['state'] | undefined })}
            aria-label="State"
          >
            {row('', 'All states', apps.length, !filter.state)}
            {order
              .filter((state) => counts.states.has(state) || filter.state === state)
              .map((state) =>
                row(state, names?.[state]?.label ?? state, counts.states.get(state) ?? 0, filter.state === state),
              )}
          </Menu.RadioGroup>
          {places.length > 1 && (
            <>
              <Menu.Separator className="menu-rule" />
              <Menu.RadioGroup
                value={filter.machine ?? ''}
                onValueChange={(machine) => onFilter({ ...filter, machine: machine || undefined })}
                aria-label="Machine"
              >
                {row('', 'All machines', undefined, !filter.machine)}
                {places.map((machine) =>
                  row(machine.id, machine.name, counts.places.get(machine.id), filter.machine === machine.id),
                )}
              </Menu.RadioGroup>
            </>
          )}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
