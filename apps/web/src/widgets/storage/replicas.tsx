import { useState } from 'react';
import { Weave } from '../../dither/charts';
import { useItems } from '../../live/hooks';
import { byName } from '../../live/lab';
import type { Cell } from '../../ui/days';
import type { FaceProps } from '../kit';
import { AMBER, RED } from '../machines/lib';
import { Big, Empty, Face, Under } from '../parts';
import type { Volume } from './use-volumes';

const rank = { failed: 0, degraded: 1, rebuilding: 2, healthy: 3 } as const;
const words = { failed: 'failed', degraded: 'degraded', rebuilding: 'rebuilding', healthy: 'healthy' } as const;
const cellOf = ({ state, copies }: Volume): Cell =>
  state === 'failed'
    ? { level: 4, tone: RED }
    : state === 'healthy'
      ? { level: (copies ?? 1) >= 3 ? 4 : 3 }
      : { level: 4, tone: AMBER };
const FEW = 40;
const MANY = 150;
export default function Replicas({ size }: FaceProps) {
  const [over, setOver] = useState<[number, number] | null>(null);
  const { items, state } = useItems('volume');
  const small = size === '1x1';
  if (!items.length)
    return (
      <Face icon="database" title="Volume health">
        {state !== 'loading' && <Empty>No volumes found</Empty>}
      </Face>
    );
  const healthy = items.filter((one) => one.state === 'healthy').length;
  const copies = items.flatMap((one) => one.copies ?? []);
  const [low, high] = [Math.min(...copies), Math.max(...copies)];
  const list = [...items]
    .sort((a, b) => rank[a.state] - rank[b.state] || (b.copies ?? 0) - (a.copies ?? 0) || byName(a, b))
    .slice(0, small ? FEW : MANY);
  const across = small ? 10 : list.length > 60 ? 25 : 15;
  const rows = Array.from({ length: Math.ceil(list.length / across) }, (_, r) =>
    Array.from({ length: across }, (_, c): Cell | null => {
      const one = list[r * across + c];
      return one ? cellOf(one) : null;
    }),
  );
  const shown = over && list[over[0] * across + over[1]];
  const ill = items.length - healthy;
  const spread = !copies.length
    ? undefined
    : low === high
      ? `${high} ${high === 1 ? 'copy' : 'copies'}`
      : `${low} to ${high} copies`;
  return (
    <Face
      icon="database"
      title="Volume health"
      aside={
        small
          ? undefined
          : shown
            ? `${shown.name}, ${shown.copies === undefined || shown.state !== 'healthy' ? words[shown.state] : `${shown.copies} copies`}`
            : spread
      }
    >
      <Big value={healthy} unit={small ? `of ${items.length}` : `of ${items.length} healthy`} />
      {small && <Under tone={ill ? 'bad' : undefined}>{ill ? `${ill} need attention` : 'volumes healthy'}</Under>}
      <Weave rows={rows} hover={over} onHover={setOver} className={small ? 'days short' : 'sync-cells'} />
    </Face>
  );
}
