import { useMemo } from 'react';
import { LiveGraph, Weave } from '../../dither/charts';
import { useFormat } from '../../format';
import { useLiveValue } from '../../live/feed';
import { useItems } from '../../live/hooks';
import { type Machine, outermost, totalsOf } from '../../live/lab';
import type { Values } from '../../live/series';
import type { Level } from '../../ui/days';
import { Icon } from '../../ui/icon';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Pair } from '../parts';

const SAMPLES = 30;
const levelOf = (load: number): Level => (load < 4 ? 0 : load < 18 ? 1 : load < 40 ? 2 : load < 70 ? 3 : 4);

export function useCpu() {
  const { items, state } = useItems('machine');
  const { cpu, threads } = totalsOf(items);
  const from = outermost(items);
  const mix = (values: Values) => {
    let load = 0;
    let all = 0;
    values.forEach((value, i) => {
      if (value === null) return;
      const own = from[i]!.threads ?? 1;
      load += value * own;
      all += own;
    });
    return all ? load / all : null;
  };
  const { now, feed } = useLiveValue('cpu', cpu, {
    past: from.map(({ id }) => ({ kind: 'machine', id, field: 'cpu' })),
    mix,
    floor: 20,
  });
  return { items, state, threads, now, feed };
}

export default function Cpu({ size, style }: FaceProps) {
  const format = useFormat();
  const { items, state, now, feed } = useCpu();
  const small = size === '1x1';
  const cores = style === 'cores';
  if (!items.length)
    return (
      <Face icon="cpu" title="CPU">
        {state !== 'loading' && <Empty>No readings yet</Empty>}
      </Face>
    );
  const recent = feed.recent(SAMPLES);
  const heat = Math.max(...items.map((machine) => machine.temperature ?? -Infinity));
  return (
    <Face
      icon="cpu"
      title="CPU"
      aside={
        small || !Number.isFinite(heat) ? undefined : (
          <>
            <Icon name="temp" size={12} /> {format.temperature(heat)}
          </>
        )
      }
    >
      <Big value={now === null ? '–' : Math.round(now)} unit={now === null ? undefined : '%'} />
      {!small && !cores && recent.length > 0 && (
        <div className="pairs">
          <Pair label="Average" value={`${Math.round(recent.reduce((a, b) => a + b, 0) / recent.length)}%`} />
          <Pair label="Peak" value={`${Math.round(Math.max(...recent))}%`} />
        </div>
      )}
      {cores ? <Cores machines={items} small={small} /> : <LiveGraph feed={feed} className="ground" />}
    </Face>
  );
}

function Cores({ machines, small }: { machines: readonly Machine[]; small: boolean }) {
  const cells = useMemo(() => {
    const loads = outermost(machines).flatMap(
      (machine) =>
        machine.perThread?.map(({ cpu }) => cpu) ?? Array<number>(machine.threads ?? 1).fill(machine.cpu ?? 0),
    );
    const shown = loads.slice(0, small ? 24 : 52);
    const rows = shown.length > 16 ? 4 : 2;
    const columns = Math.max(1, Math.ceil(shown.length / rows));
    return Array.from({ length: rows }, (_, r) =>
      Array.from({ length: columns }, (_, c) =>
        shown[r * columns + c] === undefined ? null : { level: levelOf(shown[r * columns + c]!) },
      ),
    );
  }, [machines, small]);
  return <Weave rows={cells} className="cores" />;
}
