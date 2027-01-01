import { useMemo } from 'react';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { Chip, Task, type TaskProps } from '../../ui/act';

export type Tunnel = ItemOf<'tunnel'>;
const order: Tunnel['state'][] = ['down', 'degraded', 'running', 'stopped'];
const words: Record<Tunnel['state'], string> = {
  down: 'Down',
  degraded: 'Degraded',
  running: 'Running',
  stopped: 'Stopped',
};

export function useTunnels() {
  const { items, state } = useItems('tunnel');
  const list = useMemo(
    () => [...items].sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || a.name.localeCompare(b.name)),
    [items],
  );
  return { list, down: list.filter((one) => one.state === 'down').length, state };
}

export function TunnelRow({
  tunnel,
  from,
  size,
  ...rest
}: { tunnel: Tunnel; from?: string; size?: number } & Pick<TaskProps, 'go' | 'ref'>) {
  const format = useFormat();
  const { name, state, connections, hosts, places, problem } = tunnel;
  const note = [
    connections > 0 && format.plural(connections, 'connection'),
    hosts !== undefined && format.plural(hosts, 'host name'),
    places?.join(', '),
  ];
  return (
    <Task
      {...rest}
      lead={<Chip icon="globe" size={size} from={from} />}
      title={name}
      tone={state === 'down' ? 'bad' : state === 'degraded' ? 'warn' : undefined}
      note={problem ?? note.filter(Boolean).join(', ')}
      side={state === 'down' ? <span className="bad">{words.down}</span> : words[state]}
    />
  );
}
