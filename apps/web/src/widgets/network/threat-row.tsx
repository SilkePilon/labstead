import { useMemo } from 'react';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { ActionAct, Chip, Task, type TaskProps } from '../../ui/act';
import { useGains } from '../gains';
import { useOffers } from '../machines/lib';
import { countryName } from '../sites/places';
import { useSources } from '../source';

export type Threat = ItemOf<'threat'>;
const HOURS = 24;

export function useThreats() {
  const { items, state } = useItems('threat');
  const { items: guards, state: guardState } = useItems('guard');
  const list = useMemo(
    () => [...items].sort((a, b) => Number(b.state === 'blocked') - Number(a.state === 'blocked') || b.since - a.since),
    [items],
  );
  const counted = guards.filter(({ alerts }) => alerts !== undefined);
  const targets = useMemo(
    () => counted.map(({ id }) => ({ kind: 'guard', id, field: 'alerts' })),
    [counted.map(({ id }) => id).join()],
  );
  const gains = useGains(targets);
  const known = guards.filter(({ blocked }) => blocked !== undefined);
  const listed = guards.filter((one) => one.listed !== undefined);
  return {
    list,
    guards,
    sources: useSources(guards.length ? guards : items),
    loading: state === 'loading' || guardState === 'loading' || gains.loading,
    blocked: known.length
      ? known.reduce((sum, one) => sum + one.blocked!, 0)
      : items.filter((one) => one.state === 'blocked').length,
    listed: listed.length ? listed.reduce((sum, one) => sum + one.listed!, 0) : undefined,
    isCounted: counted.length > 0,
    attacks: counted.reduce((sum, { id }) => sum + (gains.total('guard', id, 'alerts') ?? 0), 0),
    hours: Array.from({ length: HOURS }, (_, hour) =>
      counted.reduce((sum, { id }) => sum + (gains.hours('guard', id, 'alerts')[hour] ?? 0), 0),
    ),
    from: gains.from,
    trouble: guards.find((one) => one.state === 'down') ?? guards.find((one) => one.state === 'degraded'),
  };
}
export const attackStacks = (hours: number[]) =>
  hours.map((value, hour) => ({ key: String(hour), parts: [{ value, tone: 'tint' }] }));

export function ThreatRow({
  threat,
  from,
  size,
  full,
  ...rest
}: { threat: Threat; from?: string; size?: number; full?: boolean } & Pick<TaskProps, 'go' | 'ref'>) {
  const format = useFormat();
  const offer = useOffers(threat).get('unblock');
  const unblock = full ? offer : undefined;
  const { name, state, reason, country, since } = threat;
  const place = country ? (countryName(country) ?? country) : undefined;
  return (
    <Task
      {...rest}
      lead={<Chip icon="shield" size={size} from={from} />}
      title={name}
      tone={state === 'detected' ? 'warn' : undefined}
      note={[reason, place].filter(Boolean).join(', ')}
      side={unblock ? undefined : format.ago(since)}
      act={unblock && <ActionAct action={unblock} on={threat} />}
    />
  );
}
