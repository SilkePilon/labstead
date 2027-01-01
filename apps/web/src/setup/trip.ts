import type { UpdateRules } from '@labstead/protocol';
import { useMemo } from 'react';
import { faultOf, run } from '../live/call';
import { useDoc } from '../live/hooks';
import { inside, renew, session } from '../live/session';
import { signal } from '../state/signal';
import { pulse, ui } from '../state/ui';
import { type StepId, steps } from './steps';

interface Kept {
  step: StepId;
  far: number;
  platformSeen: boolean;
  appsSeen: boolean;
  picked: string[];
  without: string[];
  off: string[];
  updates: 'site' | 'other' | null;
  small: UpdateRules['small'];
  major: UpdateRules['major'];
  withoutGit: boolean;
}
export interface Trip extends Kept {
  lit: boolean;
  busy: boolean;
  asking: boolean;
  fault: string;
}
const first: Kept = {
  step: 'account',
  far: 0,
  platformSeen: false,
  appsSeen: false,
  picked: [],
  without: [],
  off: [],
  updates: null,
  small: 'auto',
  major: 'manual',
  withoutGit: false,
};
export const trip = signal<Trip>({ ...first, lit: false, busy: false, asking: false, fault: '' });

const PLACE = 'setup';
const place = (step: StepId) => steps.findIndex(({ id }) => id === step);
function readKept(account: string): Partial<Kept> | null {
  try {
    const kept = JSON.parse(localStorage.getItem(PLACE) ?? 'null') as (Kept & { account: string }) | null;
    return kept?.account === account && place(kept.step) >= 0 ? kept : null;
  } catch {
    return null;
  }
}
function keep() {
  const boot = inside();
  if (boot?.state !== 'setup') return;
  const { lit: _, busy: __, asking: ___, fault: ____, ...kept } = trip.get();
  try {
    localStorage.setItem(PLACE, JSON.stringify({ ...kept, account: boot.me.id }));
  } catch {
    return;
  }
}
trip.listen(keep);

export function resume() {
  const boot = inside();
  const kept = boot && readKept(boot.me.id);
  trip.set({
    ...first,
    ...(boot && { step: 'platform', far: 1, lit: true }),
    ...kept,
    busy: false,
    fault: '',
  });
}

export function useTripSteps() {
  const imports = useDoc('discovery')?.imports;
  const seen = trip.use(({ step, far }) => step === 'import' || far > place('import'));
  const some = imports?.some((offer) => offer.ready || offer.done !== null || offer.app) ?? false;
  return useMemo(
    () => steps.filter(({ id }) => id !== 'import' || some || (seen && imports === undefined)),
    [some, seen, imports],
  );
}

type Leave = () => Promise<unknown>;
const leaving = new Map<StepId, Leave>();
export function beforeNext(step: StepId, work: Leave) {
  leaving.set(step, work);
  return () => void leaving.delete(step);
}
export async function goTo(step: StepId) {
  const now = trip.get();
  if (now.busy || step === now.step) return;
  const work = place(step) > place(now.step) ? leaving.get(now.step) : undefined;
  if (work) {
    trip.set({ busy: true, fault: '' });
    try {
      await work();
    } catch (error) {
      return trip.set({ busy: false, fault: faultOf(error) });
    }
  }
  trip.set((old) => ({ step, busy: false, fault: '', far: Math.max(old.far, place(step)) }));
}

export async function finish(pages: string[] | null) {
  if (trip.get().busy) return;
  trip.set({ busy: true, fault: '' });
  try {
    await run('setup.finish', { pages });
    await renew();
    if (session.get().boot?.state !== 'ready') throw new Error('The setup could not be finished');
    try {
      localStorage.removeItem(PLACE);
    } catch {}
    ui.set({ light: null, spark: null });
    pulse();
  } catch (error) {
    trip.set({ busy: false, fault: faultOf(error) });
  }
}
