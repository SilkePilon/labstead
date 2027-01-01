import { useEffect, useMemo, useReducer } from 'react';
import { useDoc } from '../live/hooks';
import { serverNow } from '../live/time';
import { makeFormat, type Units } from './format';

export * from './format';

const plain: Units = {
  temperature: 'celsius',
  clock: 24,
  currency: '€',
  energyPrice: 0.25,
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
};
export function useFormat() {
  const units = useDoc('settings')?.units ?? plain;
  return useMemo(() => makeFormat(units, serverNow), [units]);
}

export function useMinute(every = 30_000) {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const timer = setInterval(tick, every);
    return () => clearInterval(timer);
  }, [every]);
}
