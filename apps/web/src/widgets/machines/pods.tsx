import { useMemo, useState } from 'react';
import { Weave } from '../../dither/charts';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import type { Cell, Level } from '../../ui/days';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Under } from '../parts';
import { AMBER, RED, useById } from './lib';

type Part = ItemOf<'part'>;
const MIB = 1024 ** 2;
const MANY_DIGITS = 100;
const FEW = 40;
const MANY = 189;
const levelOf = (memory: number): Level =>
  memory > 400 * MIB ? 4 : memory > 180 * MIB ? 3 : memory > 60 * MIB ? 2 : 1;
const cellOf = (part: Part): Cell =>
  part.state === 'down'
    ? { level: 4, tone: RED }
    : part.state === 'starting'
      ? { level: 3, tone: AMBER }
      : { level: levelOf(part.memory ?? 0) };
const rank = (part: Part) => (part.state === 'down' ? 0 : part.state === 'starting' ? 1 : 2);

export function useParts() {
  const { items, state } = useItems('part');
  return useMemo(() => {
    const active = items.filter((part) => part.state !== 'stopped');
    const pods = active.length > 0 && active.every((part) => part.type === 'pod');
    return {
      state,
      active,
      running: active.filter((part) => part.state === 'running').length,
      down: active.filter((part) => part.state === 'down'),
      word: pods ? 'pod' : 'container',
      title: pods ? 'Pods' : 'Containers',
    };
  }, [items, state]);
}
export default function Pods({ size }: FaceProps) {
  const format = useFormat();
  const [over, setOver] = useState<[number, number] | null>(null);
  const { state, active, running, down, word, title } = useParts();
  const apps = useById('app');
  const small = size === '1x1';
  const list = useMemo(() => {
    const most = small ? FEW : MANY;
    const nameOf = (part: Part) => apps.get(part.app ?? '')?.name ?? part.name;
    return [...active]
      .sort(
        (a, b) =>
          (active.length > most ? rank(a) - rank(b) || (b.memory ?? 0) - (a.memory ?? 0) : 0) ||
          nameOf(a).localeCompare(nameOf(b)) ||
          a.id.localeCompare(b.id),
      )
      .slice(0, most);
  }, [active, apps, small]);
  if (!active.length)
    return (
      <Face icon="pods" title={title}>
        {state !== 'loading' && <Empty>No containers running</Empty>}
      </Face>
    );
  const columns = small ? 10 : list.length > 126 ? 27 : list.length > 42 ? 21 : 13;
  const rows = Array.from({ length: Math.ceil(list.length / columns) }, (_, r) =>
    Array.from({ length: columns }, (_, c): Cell | null => {
      const part = list[r * columns + c];
      return part ? cellOf(part) : null;
    }),
  );
  const shown = over && list[over[0] * columns + over[1]];
  const failing = down.length ? `${down.length} down` : undefined;
  return (
    <Face
      icon="pods"
      title={title}
      aside={
        small ? undefined : shown ? (
          `${apps.get(shown.app ?? '')?.name ?? shown.name}, ${
            shown.state === 'down'
              ? (shown.problem ?? 'down')
              : shown.state === 'starting'
                ? 'starting'
                : shown.memory === undefined
                  ? 'running'
                  : format.memory(shown.memory)
          }`
        ) : failing ? (
          <span className="bad">{failing}</span>
        ) : (
          'All running'
        )
      }
    >
      <Big value={running} unit={small ? (running < MANY_DIGITS ? 'running' : undefined) : `${word}s running`} />
      {small && (
        <Under tone={failing ? 'bad' : undefined}>
          {failing ?? (running < MANY_DIGITS ? 'No failures' : 'running')}
        </Under>
      )}
      <Weave rows={rows} hover={over} onHover={setOver} className={small ? 'days short' : 'sync-cells'} />
    </Face>
  );
}
