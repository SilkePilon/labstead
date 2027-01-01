import type { UpdatePreview, UpdateRules } from '@labstead/protocol';
import { DAY } from '../clock.ts';
import { isAutomatic } from './decide.ts';

export interface Happened {
  at: number;
  size?: 'major' | 'minor' | 'patch' | 'build' | 'packages';
  grade: 'ok' | 'look' | 'stop';
  secure: boolean;
  releasedAt: number | null;
  failed: boolean;
  replacedAt?: number;
}

const DAYS = 30;
export const preview = (list: readonly Happened[], rules: UpdateRules, now: number): UpdatePreview => {
  const days = Array.from({ length: DAYS }, () => ({ automatic: 0, manual: 0, failed: 0 }));
  const first = Math.floor(now / DAY) - DAYS + 1;
  const result: UpdatePreview = { automatic: 0, manual: 0, prevented: 0, days };
  for (const one of list) {
    const day = days[Math.floor(one.at / DAY) - first];
    if (!day) continue;
    const automatic = one.grade === 'ok' && isAutomatic({ size: one.size }, rules);
    const open = rules.security && one.secure ? 0 : (one.releasedAt ?? one.at) + rules.age * DAY;
    const skipped = automatic && one.replacedAt !== undefined && one.replacedAt < open;
    if (one.failed) {
      if (!automatic || skipped) result.prevented++;
      else day.failed++;
    }
    if (skipped) continue;
    if (automatic) {
      result.automatic++;
      day.automatic++;
    } else {
      result.manual++;
      day.manual++;
    }
  }
  return result;
};
