import { useMemo } from 'react';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { useGains } from '../gains';
import { useEach, useOfferOf } from '../offers';
import { useSources } from '../source';

export type Adblock = ItemOf<'adblock'>;
const HOURS = 24;
export function sharpShare(part: number, whole: number): number {
  const share = whole > 0 ? (part / whole) * 100 : 0;
  return share < 10 ? Math.round(share * 10) / 10 : Math.round(share);
}
export function useAdblock(only?: string) {
  const { items, state } = useItems('adblock');
  const sources = useSources(items);
  const list = useMemo(() => (only ? items.filter(({ id }) => id === only) : items), [items, only]);
  const targets = useMemo(
    () => list.flatMap(({ id }) => ['queries', 'blocked'].map((field) => ({ kind: 'adblock', id, field }))),
    [list.map(({ id }) => id).join()],
  );
  const gains = useGains(targets);
  const sumOf = (field: 'queries' | 'blocked') =>
    list.reduce((sum, item) => sum + (gains.total('adblock', item.id, field) ?? item[field]), 0);
  const hours = Array.from({ length: HOURS }, (_, hour) => {
    const at = (field: string) => list.reduce((sum, { id }) => sum + (gains.hours('adblock', id, field)[hour] ?? 0), 0);
    return { total: at('queries'), blocked: at('blocked') };
  });
  const queries = sumOf('queries');
  const blocked = sumOf('blocked');
  const working = list.filter((item) => item.state !== 'down');
  const paused = working.length > 0 && working.every((item) => item.state === 'stopped');
  const offerOf = useOfferOf();
  const action = paused ? 'resume' : 'pause';
  const targetsOf = working.filter(
    (item) => (paused ? item.state === 'stopped' : item.state !== 'stopped') && offerOf(item, action),
  );
  const pause = useEach('adblock', 'pause', targetsOf);
  const resume = useEach('adblock', 'resume', targetsOf);
  const work = paused ? resume : pause;
  const busy = [pause, resume].some(({ phase }) => phase === 'asking' || phase === 'busy' || phase === 'approval');
  const until = Math.max(0, ...working.map(({ pausedUntil = 0 }) => pausedUntil));
  return {
    list,
    all: items,
    sources,
    state,
    hours,
    loading: state === 'loading' || gains.loading,
    from: gains.from,
    queries,
    blocked,
    share: queries > 0 ? sharpShare(blocked, queries) : undefined,
    down: list.length > 0 && !working.length,
    paused,
    until: paused && until ? until : undefined,
    toggle: targetsOf.length ? { run: work.run, busy, fault: work.fault } : undefined,
  };
}
export type AdblockNow = ReturnType<typeof useAdblock>;
