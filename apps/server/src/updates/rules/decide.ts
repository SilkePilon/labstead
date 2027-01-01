import type { UpdatePolicy, UpdateRules, UpdateState } from '@labstead/protocol';
import type { Assessment, Pending } from '../checks/index.ts';
import { DAY } from '../clock.ts';
import type { PlanRow } from '../store.ts';
import { nextSlot } from './time.ts';

export interface Decision {
  state: UpdateState;
  plannedAt: number | null;
  planned?: 'rule' | 'time' | 'idle';
  anyway?: boolean;
}
export interface Given {
  rules: UpdateRules;
  policy?: UpdatePolicy;
  plan?: PlanRow;
  skipped?: string;
  held?: boolean;
  quiet?: number | null;
  zone: string;
  now: number;
}

const rest = (state: UpdateState): Decision => ({ state, plannedAt: null });

export const isAutomatic = ({ size }: Pick<Pending, 'size'>, rules: UpdateRules, policy?: UpdatePolicy) =>
  policy?.how ? policy.how === 'auto' : (size === 'major' ? rules.major : rules.small) === 'auto';

export const openFrom = (pending: Pick<Pending, 'releasedAt' | 'seenAt'>, secure: boolean, rules: UpdateRules) =>
  rules.security && secure ? 0 : (pending.releasedAt ?? pending.seenAt) + rules.age * DAY;

export const decide = (pending: Pending, { grade, needs }: Assessment, given: Given): Decision => {
  const { rules, policy, plan, skipped, held, quiet, zone, now } = given;
  if (skipped === pending.available) return rest('skipped');
  if (plan && plan.way !== 'rule' && plan.version === pending.available) {
    const planned = plan.way === 'idle' ? 'idle' : 'time';
    const at =
      plan.way === 'window'
        ? nextSlot(plan.time ?? now, rules.window ?? { from: '03:00', to: '05:00' }, zone)
        : plan.time;
    return { state: 'scheduled', plannedAt: plan.way === 'idle' ? (quiet ?? null) : at, planned, anyway: true };
  }
  if (grade === 'stop') return rest('blocked');
  if (grade === 'look') return rest('review');
  if (held || !isAutomatic(pending, rules, policy)) return rest('ready');
  const planned = needs.includes('sessions') ? 'idle' : 'rule';
  if (plan?.way === 'rule' && plan.version === pending.available && plan.time !== null)
    return { state: 'scheduled', plannedAt: plan.time, planned };
  const open = openFrom(pending, needs.includes('security'), rules);
  const at = nextSlot(Math.max(now, open), rules.window, zone);
  return { state: 'scheduled', plannedAt: at, planned };
};
