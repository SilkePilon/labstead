import { useMemo } from 'react';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { Chip, Task, type TaskProps } from '../../ui/act';
import { AppMark } from '../../ui/logo';
import { useById } from '../machines/lib';
import { locks } from './public-row';

export type Route = ItemOf<'route'>;
const places: Record<NonNullable<Route['reach']>, string> = {
  public: 'Public',
  private: 'Private',
  local: 'Local only',
};
const order: Route['state'][] = ['down', 'starting', 'running', 'stopped'];

export function useRoutes() {
  const { items, state } = useItems('route');
  const list = useMemo(
    () =>
      [...items].sort(
        (a, b) =>
          order.indexOf(a.state) - order.indexOf(b.state) || a.name.localeCompare(b.name, undefined, { numeric: true }),
      ),
    [items],
  );
  return { list, down: list.filter((route) => route.state === 'down').length, state };
}

export function RouteRow({
  route,
  from,
  size,
  full,
  ...rest
}: { route: Route; from?: string; size?: number; full?: boolean } & Pick<TaskProps, 'go' | 'ref'>) {
  const app = useById('app').get(route.app ?? '');
  const lock = full && route.protection && route.protection !== 'none' ? locks[route.protection] : undefined;
  const lead = app ? (
    <AppMark name={app.logo} label={app.name} size={size ?? 36} from={from} />
  ) : (
    <Chip icon="globe" size={size} from={from} />
  );
  return (
    <Task
      {...rest}
      lead={lead}
      title={route.name}
      tone={route.state === 'down' ? 'bad' : undefined}
      note={app?.name ?? route.target?.replace(/^https?:\/\//, '')}
      side={
        route.state === 'down' ? (
          <span className="bad">Down</span>
        ) : route.state === 'stopped' ? (
          'Stopped'
        ) : (
          [route.reach && places[route.reach], lock].filter(Boolean).join(', ')
        )
      }
    />
  );
}
