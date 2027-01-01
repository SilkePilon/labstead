import { useLayoutEffect, useMemo, useRef } from 'react';
import { useTone } from '../../dither/charts';
import { type Column, columns } from '../../dither/columns';
import { type Machine, share } from '../../live/lab';
import { ItemMark } from '../../ui/mark';
import { Name } from '../../ui/name';
import type { Failing } from './use-failover';

const usedOf = (machine: Machine) =>
  machine.state === 'online' ? Math.min(1, (share(machine.memoryUsed, machine.memorySize) ?? 0) / 100) : 0;
function useColumns(machines: readonly Machine[], failing: Failing, pick: string | null) {
  const host = useRef<HTMLDivElement>(null);
  const plot = useRef<ReturnType<typeof columns> | null>(null);
  const tone = useTone();
  const next = useMemo((): Column[] => {
    const after = pick ? failing.fall(pick).memory : {};
    return machines.map((machine) => {
      const used = usedOf(machine);
      const then = after[machine.id];
      return {
        used,
        extra: then === undefined ? 0 : Math.max(0, Math.min(1, then / 100) - used),
        gone: machine.id === pick ? 1 : 0,
      };
    });
  }, [machines, failing, pick]);
  const first = useRef(next);
  useLayoutEffect(() => {
    const made = columns(host.current!, tone, first.current);
    plot.current = made;
    return () => made.stop();
  }, [machines.length]);
  useLayoutEffect(() => {
    first.current = next;
    plot.current?.move(next);
  }, [next]);
  useLayoutEffect(() => plot.current?.tone(tone), [tone]);
  return host;
}

export function FallColumns({
  failing,
  machines,
  pick,
  onPick,
  kept,
  onKeep,
  id,
  bare,
  size = 34,
}: {
  failing: Failing;
  machines: readonly Machine[];
  pick: string | null;
  onPick: (id: string | null) => void;
  kept: string | null;
  onKeep: (id: string | null) => void;
  id?: string;
  bare?: boolean;
  size?: number;
}) {
  const host = useColumns(machines, failing, pick);
  const after = pick ? failing.fall(pick).memory : undefined;
  const shareOf = (machine: Machine) => {
    const known = after?.[machine.id] ?? share(machine.memoryUsed, machine.memorySize);
    return known === undefined ? '–' : `${Math.round(known)}%`;
  };
  return (
    <div className={`fall${bare ? ' bare' : ''}`} onPointerLeave={() => onPick(kept)}>
      <div className="fall-wide" style={{ minWidth: machines.length * (bare ? 0 : 62) }}>
        <div ref={host} className="fall-plot" aria-hidden />
        <ul style={{ gridTemplateColumns: `repeat(${machines.length}, minmax(0, 1fr))` }}>
          {machines.map((machine) => (
            <li key={machine.id}>
              <button
                type="button"
                aria-pressed={pick === machine.id}
                aria-label={`Simulate failure of ${machine.name}`}
                onPointerEnter={(event) => event.pointerType === 'mouse' && onPick(machine.id)}
                onFocus={() => onPick(machine.id)}
                onClick={(event) => {
                  event.stopPropagation();
                  const next = kept === machine.id ? null : machine.id;
                  onKeep(next);
                  onPick(next);
                }}
              >
                <span className="fall-share tab">
                  {machine.id === pick || machine.state !== 'online' ? 'Off' : shareOf(machine)}
                </span>
                <ItemMark item={machine} size={size} from={id && `${id}/${machine.id}`} />
                <span className="fall-name cut">
                  <Name>{machine.name}</Name>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
