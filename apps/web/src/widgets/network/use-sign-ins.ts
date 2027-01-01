import { useMemo } from 'react';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { useGains } from '../gains';
import { RED } from '../machines/lib';
import { useSources } from '../source';

export type SignInService = ItemOf<'signIn'>;
type Counted = 'signIns' | 'failures';
const HOURS = 24;
const order: SignInService['state'][] = ['down', 'degraded', 'running', 'stopped'];

export function useSignIns() {
  const { items, state } = useItems('signIn');
  const sources = useSources(items);
  const list = useMemo(
    () => [...items].sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || a.name.localeCompare(b.name)),
    [items],
  );
  const counted = list.filter(({ signIns }) => signIns !== undefined);
  const targets = useMemo(
    () => counted.flatMap(({ id }) => ['signIns', 'failures'].map((field) => ({ kind: 'signIn', id, field }))),
    [counted.map(({ id }) => id).join()],
  );
  const gains = useGains(targets);
  const totalOf = (field: Counted) => counted.reduce((sum, { id }) => sum + (gains.total('signIn', id, field) ?? 0), 0);
  const mostOf = (field: 'users' | 'unsafe' | 'apps') => {
    const known = list.flatMap((one) => one[field] ?? []);
    return known.length ? Math.max(...known) : undefined;
  };
  const hours = Array.from({ length: HOURS }, (_, hour) => {
    const at = (field: Counted) =>
      counted.reduce((sum, { id }) => sum + (gains.hours('signIn', id, field)[hour] ?? 0), 0);
    return { signIns: at('signIns'), failures: at('failures') };
  });
  return {
    list,
    state,
    sources,
    hours,
    from: gains.from,
    loading: state === 'loading' || gains.loading,
    isCounted: counted.length > 0,
    signIns: totalOf('signIns'),
    failures: totalOf('failures'),
    users: mostOf('users'),
    unsafe: mostOf('unsafe'),
    apps: mostOf('apps'),
    trouble: list.find((one) => one.state === 'down') ?? list.find((one) => one.state === 'degraded'),
  };
}
export type SignInsNow = ReturnType<typeof useSignIns>;

export const signInStacks = (hours: SignInsNow['hours']) =>
  hours.map(({ signIns, failures }, hour) => ({
    key: String(hour),
    parts: [
      { value: signIns, tone: 'tint' },
      { value: failures, tone: RED },
    ],
  }));
