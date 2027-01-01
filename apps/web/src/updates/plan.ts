import type { Waiting } from '@labstead/protocol';
import { useMemo } from 'react';
import { useDoc, useList, useLost } from '../live/hooks';
import { serverNow } from '../live/time';
import { isReady } from '../live/topics';

export type Group = 'running' | 'undo' | 'done' | 'failed' | 'look' | 'self' | 'ok' | 'stuck' | 'back' | 'skipped';
const groups: Record<Waiting['state'], Group> = {
  installing: 'running',
  rollingBack: 'undo',
  installed: 'done',
  failed: 'failed',
  review: 'look',
  scheduled: 'self',
  ready: 'ok',
  blocked: 'stuck',
  rolledBack: 'back',
  skipped: 'skipped',
};
export const groupOf = ({ state }: Pick<Waiting, 'state'>) => groups[state];
export const order: Group[] = ['running', 'undo', 'done', 'failed', 'look', 'self', 'ok', 'stuck', 'back', 'skipped'];
export const names: Record<Group, string> = {
  running: 'Installing',
  undo: 'Rolling back',
  done: 'Installed',
  failed: 'Failed',
  look: 'Review required',
  self: 'Scheduled',
  ok: 'Ready to install',
  stuck: 'Blocked',
  back: 'Rolled back',
  skipped: 'Skipped',
};

const MINUTE = 60_000;
const secure = ({ needs }: Waiting) => Number(needs.includes('security'));
const byName = (a: Waiting, b: Waiting) => a.target.name.localeCompare(b.target.name, 'en', { numeric: true });
const sorts: Partial<Record<Group, (a: Waiting, b: Waiting) => number>> = {
  done: (a, b) => (b.installedAt ?? 0) - (a.installedAt ?? 0),
  self: (a, b) => (a.plannedAt ?? Infinity) - (b.plannedAt ?? Infinity),
};
export function planOf(list: readonly Waiting[]) {
  const sorted = new Map<Group, Waiting[]>();
  for (const one of list) sorted.set(groupOf(one), [...(sorted.get(groupOf(one)) ?? []), one]);
  for (const [group, own] of sorted) own.sort((a, b) => sorts[group]?.(a, b) || secure(b) - secure(a) || byName(a, b));
  const of = (group: Group) => sorted.get(group) ?? [];
  const ready = [...of('self'), ...of('ok')].filter(({ grade }) => grade === 'ok');
  const fresh = of('done').filter(({ installedAt = 0 }) => serverNow() - installedAt < MINUTE);
  return {
    all: order.flatMap(of),
    of,
    look: of('look'),
    self: of('self'),
    stuck: of('stuck'),
    done: of('done'),
    failed: of('failed'),
    ready,
    batch: [...of('running'), ...of('undo'), ...fresh],
  };
}
export function usePlan() {
  const list = useList('waiting');
  const doc = useDoc('updates');
  const lost = useLost();
  const manager = doc?.manager ?? 'unknown';
  return useMemo(
    () => ({
      ...planOf(list),
      rules: doc?.rules,
      checked: doc?.checked ?? null,
      left: doc?.left ?? 0,
      checking: doc?.busy ?? false,
      unsure: doc?.manager === 'unknown',
      state: lost
        ? ('lost' as const)
        : manager !== 'unknown' && isReady('waiting')
          ? ('ready' as const)
          : ('loading' as const),
      other: manager === 'site' || manager === 'unknown' ? undefined : manager,
    }),
    [list, doc, lost, manager],
  );
}
export type Plan = ReturnType<typeof usePlan>;
export const nightOf = (plan: Pick<Plan, 'rules'>) => plan.rules?.window?.from ?? '03:00';
